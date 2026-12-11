import type { Kind, ReportImport, Rows, ShopeeOptions, Store } from './model'

function appendUnique<T>(old: T[], incoming: T[], key: (value: T) => string = value => JSON.stringify(value)) {
  const seen = new Set(old.map(key))
  return [...old, ...incoming.filter(value => {
    const id = key(value)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })]
}

export function saveReport(store: Store, kind: Kind, rows: Rows[Kind][], replace: boolean, metadata: ReportImport, options?: ShopeeOptions): Store {
  if (!rows.length) return store
  const previous = replace ? [] : store[kind]
  const next = appendUnique(previous, rows, row => 'entryId' in row && row.entryId
    ? JSON.stringify([row.date, 'order' in row ? row.order : '', row.entryId]) : JSON.stringify(row))
  const previousImports = replace ? [] : store.reportImports?.[kind] ?? []
  const reportImports = {
    ...store.reportImports,
    [kind]: appendUnique(previousImports, next.length > previous.length ? [{ ...metadata, rows: next.length - previous.length }] : []),
  }
  if (kind !== 'income') return { ...store, [kind]: next, reportImports }
  return {
    ...store, income: next as Store['income'], reportImports, shopee: {
      ...store.shopee,
      adjustments: appendUnique(replace ? [] : store.shopee?.adjustments ?? [], options?.adjustments ?? []),
      checks: appendUnique(replace ? [] : store.shopee?.checks ?? [], options?.checks ?? []),
      importNotes: appendUnique(replace ? [] : store.shopee?.importNotes ?? [], options?.importNotes ?? []),
      includeAdjustments: replace || options?.adjustments?.some(row => !store.shopee?.adjustments?.some(previous => JSON.stringify(previous) === JSON.stringify(row))) ? false : store.shopee?.includeAdjustments,
    },
  }
}

export function deleteReport(store: Store, kind: Kind): Store {
  const next = { ...store, [kind]: [], reportImports: { ...store.reportImports, [kind]: [] } }
  if (kind !== 'income') return next
  return { ...next, shopee: { ...store.shopee, adjustments: [], checks: [], importNotes: [], includeAdjustments: false } }
}
