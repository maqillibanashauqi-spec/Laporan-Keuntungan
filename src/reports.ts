import { identity, type Ad, type ImportArchive, type ImportCounts, type Kind, type ReportBatch, type ReportImport, type Rows, type ShopeeOptions, type Store } from './model'

type ImportRow = Rows[Kind]
const emptyCounts = (): ImportCounts => ({ added: 0, duplicates: 0, updated: 0, failed: 0, conflicts: 0 })
const kinds = ['orders', 'income', 'ads', 'balance'] as const

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, field: unknown) => field && typeof field === 'object' && !Array.isArray(field)
    ? Object.fromEntries(Object.entries(field).sort(([a], [b]) => a.localeCompare(b))) : field)
}
function content(row: ImportRow) {
  // Shopee-generated IDs encode the entire original row and its occurrence.
  if ('entryId' in row && row.entryId?.startsWith('["{')) return canonical({ ...row, entryId: undefined })
  return canonical(row)
}

function transactionKey(row: ImportRow) {
  if ('kind' in row && 'amount' in row && 'date' in row) {
    return row.entryId
      ? JSON.stringify([row.date, row.entryId])
      : JSON.stringify([row.date, row.kind, row.amount, row.description ?? '', row.balanceBefore ?? '', row.balanceAfter ?? ''])
  } else if ('order' in row) {
    if ('fees' in row) {
      const native = row.shopee
      if (native) return JSON.stringify([row.order, row.date, native.level, native.application,
        native.lineId ?? (native.level === 'Sku' ? [identity(native), native.variation, native.name] : undefined)])
      return JSON.stringify([row.order, row.date, row.entryId])
    }
    if (row.lineId) return JSON.stringify([row.order, row.lineId])
    if (row.sku || row.variationId || row.productId) return JSON.stringify([row.order, identity(row), row.variation])
  } else if (row.entryId && !row.entryId.startsWith('["{')) {
    return JSON.stringify([row.date, row.periodEnd, row.entryId])
  } else if (!row.periodEnd) {
    return JSON.stringify([row.date, identity(row), row.name, row.adType])
  }
  return undefined
}

function group(rows: ImportRow[], keyOf: (row: ImportRow) => string) {
  const index = new Map<string, ImportRow[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const existing = index.get(key)
    if (existing) existing.push(row)
    else index.set(key, [row])
  }
  return index
}

function mergeRows(previous: ImportRow[], incoming: ImportRow[]) {
  const counts = emptyCounts()
  const key = (row: ImportRow) => transactionKey(row) ?? content(row)
  const groups = group(previous, key)
  for (const [id, rows] of group(incoming, key)) {
    const existing = groups.get(id) ?? []
    const exact = group(existing, content)
    const additions = rows.filter(row => {
      if (exact.get(content(row))?.pop()) { counts.duplicates++; return false }
      return true
    })
    if (!existing.length) {
      const first = rows[0]
      const uniqueId = ('lineId' in first && first.lineId) || ('entryId' in first && first.entryId && !first.entryId.startsWith('["{'))
      if (uniqueId && rows.length > 1) {
        if (rows.some(row => content(row) !== content(first))) { counts.conflicts += rows.length; continue }
        groups.set(id, [first]); counts.added++; counts.duplicates += rows.length - 1
      } else {
        counts.added += rows.length
        groups.set(id, rows)
      }
    } else if (additions.length) {
      const candidate = rows[0]
      const canUpdate = 'fees' in candidate ? Boolean(candidate.shopee || candidate.entryId)
        : 'order' in candidate ? Boolean(candidate.lineId || candidate.sku || candidate.variationId)
          : 'kind' in candidate ? Boolean(candidate.entryId)
            : Boolean(candidate.entryId || candidate.name || candidate.productId || candidate.sku)
      if (existing.length === 1 && rows.length === 1 && canUpdate) {
        groups.set(id, rows)
        counts.updated++
      } else if (existing.every(row => content(row) === content(rows[0])) && rows.every(row => content(row) === content(rows[0]))) {
        const first = rows[0]
        const uniqueId = ('lineId' in first && first.lineId) || ('entryId' in first && first.entryId && !first.entryId.startsWith('["{'))
        if (uniqueId) counts.duplicates += additions.length
        else { counts.added += additions.length; groups.set(id, [...existing, ...additions]) }
      } else counts.conflicts += additions.length
    }
  }
  return { rows: [...groups.values()].flat(), counts }
}

function openArchive(store: Store): ImportArchive {
  return store.importArchive ?? { baseline: { rows: { orders: store.orders, income: store.income, ads: store.ads, balance: store.adBalances ?? [] }, history: store.reportImports, options: store.shopee }, batches: [] }
}

const windowKey = (row: Ad) => `${row.date}/${row.periodEnd ?? row.date}`
function overlaps(a: Ad[], b: Ad[]) {
  const spans = (rows: Ad[]) => [...new Map(rows.map(row => [windowKey(row), row])).values()]
  const second = spans(b)
  return spans(a).some(row => second.some(other => (row.periodEnd || other.periodEnd) &&
    row.date <= (other.periodEnd ?? other.date) && other.date <= (row.periodEnd ?? row.date)))
}
function uniqueBy<T>(rows: T[], key: (row: T) => string) {
  return [...new Map(rows.map(row => [key(row), row])).values()]
}
function resolveRows(archive: ImportArchive, kind: Kind) {
  const ignored = new Set(archive.ignoredLegacyAds)
  const baseline = archive.baseline.rows[kind].filter(row => kind !== 'ads' || !ignored.has(windowKey(row as Ad)))
  return archive.batches.filter(batch => batch.kind === kind && !batch.excluded)
    .reduce<ImportRow[]>((rows, batch) => mergeRows(rows, batch.rows).rows, baseline)
}
function rebuild(store: Store, archive: ImportArchive): Store {
  const live = archive.batches.filter(batch => !batch.excluded)
  const forKind = (kind: Kind) => live.filter(batch => batch.kind === kind)
  const storedOrders = resolveRows(archive, 'orders') as Rows['orders'][]
  const occurrences = new Map<string, number>()
  const orders = forKind('orders').length ? storedOrders.map(row => {
    if (row.lineId) return row
    const key = content(row)
    const occurrence = (occurrences.get(key) ?? 0) + 1
    occurrences.set(key, occurrence)
    return { ...row, lineId: JSON.stringify([key, occurrence]) }
  }) : storedOrders
  const options = [archive.baseline.options, ...forKind('income').map(batch => batch.options)]
  const reportImports = Object.fromEntries(kinds.map(kind => [
    kind, [...(archive.baseline.history?.[kind] ?? []), ...forKind(kind).map(batch => batch.info)],
  ]))
  return {
    ...store, importArchive: archive, reportImports, orders, income: resolveRows(archive, 'income') as Rows['income'][],
    ads: resolveRows(archive, 'ads') as Ad[], adBalances: resolveRows(archive, 'balance') as Rows['balance'][],
    shopee: {
      ...store.shopee,
      adjustments: uniqueBy(options.flatMap(option => option?.adjustments ?? []), row =>
        row.reference ? JSON.stringify([row.reference, row.order, row.name]) : JSON.stringify(row)),
      checks: uniqueBy(options.flatMap(option => option?.checks ?? []), row => JSON.stringify([row.periodStart, row.periodEnd])),
      supportingChecks: uniqueBy(options.flatMap(option => option?.supportingChecks ?? []), row => JSON.stringify([row.worksheet, row.periodStart, row.periodEnd])),
      importNotes: [...new Set(options.flatMap(option => option?.importNotes ?? []))],
    },
  }
}

function without(archive: ImportArchive, kind: Kind, id?: string): ImportArchive {
  if (id) return { ...archive, batches: archive.batches.filter(batch => batch.kind !== kind || batch.info.id !== id) }
  return {
    ...archive, batches: archive.batches.filter(batch => batch.kind !== kind),
    ignoredLegacyAds: kind === 'ads' ? [] : archive.ignoredLegacyAds,
    baseline: {
      rows: { ...archive.baseline.rows, [kind]: [] },
      history: { ...archive.baseline.history, [kind]: [] },
      options: kind === 'income' ? undefined : archive.baseline.options,
    },
  }
}

export type ImportChoice = { replace?: boolean; id?: string; preferIncomingAds?: boolean }
export function importReport(store: Store, kind: Kind, rows: ImportRow[], metadata: ReportImport, options?: ShopeeOptions, choice: ImportChoice = {}) {
  let archive = openArchive(store)
  const counts = emptyCounts()
  if (!rows.length) return { store, counts }
  // A repeated export with another filename has the same normalized transactions.
  const fingerprint = (reportRows: ImportRow[]) => JSON.stringify(reportRows.map(content).sort())
  const exact = !choice.replace && archive.batches.find(batch => batch.kind === kind && !batch.excluded &&
    fingerprint(batch.rows) === fingerprint(rows) && JSON.stringify(batch.options) === JSON.stringify(options))
  if (exact) return { store, counts: { ...counts, duplicates: rows.length } }
  if (choice.replace || choice.id) archive = without(archive, kind, choice.id)
  if (kind === 'ads') {
    const incoming = rows as Ad[]
    const ignored = new Set(archive.ignoredLegacyAds)
    const legacy = archive.baseline.rows.ads.filter(row => !ignored.has(windowKey(row)) && overlaps([row], incoming))
    const conflicting = archive.batches.filter(batch => batch.kind === 'ads' && !batch.excluded && overlaps(batch.rows as Ad[], incoming))
    if ((legacy.length || conflicting.length) && !choice.preferIncomingAds) {
      // Older snapshots have no batch ownership. Exact active rows can still be identified as duplicates.
      const active = rebuild(store, archive).ads
      const merged = mergeRows(active, incoming)
      if (merged.counts.duplicates === incoming.length) return { store, counts: merged.counts }
      return { store, counts, blocked: 'ads' as const, overlapping: conflicting.map(batch => batch.info.filename), legacyOverlap: Boolean(legacy.length) }
    }
    archive = {
      ...archive, ignoredLegacyAds: [...new Set([...ignored, ...legacy.map(windowKey)])],
      batches: archive.batches.map(batch => conflicting.includes(batch) ? { ...batch, excluded: true } : batch),
    }
  }
  const current = rebuild(store, archive)
  const merged = mergeRows(resolveRows(archive, kind), rows)
  if (merged.counts.conflicts) return { store, counts: { ...merged.counts, added: 0, updated: 0 }, blocked: 'identity' as const }
  const optionsChanged = Boolean(options && (
    options.adjustments?.some(row => !current.shopee?.adjustments?.some(previous => JSON.stringify(previous) === JSON.stringify(row))) ||
    options.checks?.some(row => !current.shopee?.checks?.some(previous => JSON.stringify(previous) === JSON.stringify(row))) ||
    options.supportingChecks?.some(row => !current.shopee?.supportingChecks?.some(previous => JSON.stringify(previous) === JSON.stringify(row))) ||
    options.importNotes?.some(note => !current.shopee?.importNotes?.includes(note))))
  // Keep independently imported overlapping files so removing one source can reveal the other.
  if (!merged.counts.added && !merged.counts.updated && !optionsChanged && !choice.id && !choice.replace) return { store, counts: merged.counts }
  const days = rows.flatMap(row => [row.date, 'periodEnd' in row ? row.periodEnd ?? row.date : row.date]).sort()
  const info = { ...metadata, from: metadata.from ?? days[0], to: metadata.to ?? days.at(-1),
    id: choice.id ?? metadata.id ?? crypto.randomUUID(), importedAt: metadata.importedAt ?? new Date().toISOString(), counts: merged.counts }
  const batch: ReportBatch = { kind, info, rows, options }
  const next = rebuild(current, { ...archive, batches: [...archive.batches, batch] })
  if (kind === 'income' && (choice.replace || choice.id || optionsChanged || merged.counts.updated)) {
    next.shopee = { ...next.shopee, includeAdjustments: false }
  }
  return { store: next, counts: merged.counts }
}

export function saveReport(store: Store, kind: Kind, rows: ImportRow[], replace: boolean, metadata: ReportImport, options?: ShopeeOptions): Store {
  return importReport(store, kind, rows, metadata, options, { replace }).store
}
export function deleteReport(store: Store, kind: Kind, id?: string): Store {
  const next = rebuild(store, without(openArchive(store), kind, id))
  if (kind === 'income') next.shopee = { ...next.shopee, includeAdjustments: false }
  return next
}
export function restoreAdReport(store: Store, id: string) {
  const archive = openArchive(store)
  const batch = archive.batches.find(batch => batch.info.id === id && batch.kind === 'ads' && batch.excluded)
  if (!batch) return store
  return importReport(store, 'ads', batch.rows, batch.info, batch.options, { id, preferIncomingAds: true }).store
}

export function restoreLegacyAds(store: Store) {
  const archive = openArchive(store)
  const ignored = new Set(archive.ignoredLegacyAds)
  const restoring = archive.baseline.rows.ads.filter(row => ignored.has(windowKey(row)))
  if (!restoring.length) return store
  return rebuild(store, { ...archive, ignoredLegacyAds: [],
    batches: archive.batches.map(batch => batch.kind === 'ads' && overlaps(batch.rows as Ad[], restoring)
      ? { ...batch, excluded: true } : batch) })
}
