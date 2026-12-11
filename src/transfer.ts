import Papa from 'papaparse'
import { isoDate, hasIdentity, money, expenseClasses, expenseCategories, labels, type AdBalance, type Cost, type Expense, type ImportArchive, type Kind, type Store } from './model'
import type { BusinessReportTable } from './businessTables'
import type { State } from './storage'
import type { analyze } from './engine'
type Report = ReturnType<typeof analyze>

const spreadsheetValue = (value: unknown): unknown =>
  typeof value === 'string' && /^[=+\-@\t\r]/.test(value.trimStart()) ? `'${value}` : value
const spreadsheetRow = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).map(([key, value]) => [key, spreadsheetValue(value)]))

export function download(name: string, content: string, type: string) {
  const address = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = address
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(address), 1000)
}
export function exportCosts(costs: Cost[]) {
  download('hpp.csv', Papa.unparse(costs, { columns: ['productId', 'sku', 'variationId', 'name', 'variation', 'cost'], escapeFormulae: true }), 'text/csv;charset=utf-8')
}
export async function importCosts(file: File) {
  if (file.size > 10 * 1024 * 1024) throw new Error('Ukuran template CSV HPP melebihi batas 10 MB.')
  const csv = Papa.parse<Record<string, string>>(await file.text(), { header: true, skipEmptyLines: 'greedy' })
  if (csv.errors.some(e => e.type !== 'Delimiter') || !csv.meta.fields?.includes('cost')) throw new Error('Gunakan template CSV HPP yang diekspor dari aplikasi.')
  return csv.data.map((r, i): Cost => {
    const clean = (value?: string) => {
      const text = value?.trim().replace(/^['"](?=[=+\-@])/, '')
      if (text && /^[=+\-@]/.test(text)) throw new Error(`Identitas atau nama pada baris ${i + 2} berpotensi sebagai formula.`)
      return text
    }
    const product = { productId: clean(r.productId), sku: clean(r.sku), variationId: clean(r.variationId), name: clean(r.name), variation: clean(r.variation) }
    const value = r.cost?.trim()
    if (!hasIdentity(product) || !value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`HPP tidak valid pada baris ${i + 2}.`)
    return { ...product, cost: Number(value) }
  })
}
const record = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v))
const text = (v: unknown): v is string => typeof v === 'string' && Boolean(v.trim())
const optionalText = (v: unknown) => v === undefined || typeof v === 'string'
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v)
const nonnegative = (v: unknown): v is number => integer(v) && v >= 0
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER
const optionalNumber = (v: unknown) => v === undefined || finite(v)
const numericRecord = (v: unknown) => record(v) && Object.values(v).every(finite)
const optionalBoolean = (v: unknown) => v === undefined || typeof v === 'boolean'
const optionalInt = (v: unknown) => v === undefined || integer(v)
const optionalUnits = (v: unknown) => v === undefined || nonnegative(v)
const day = (v: unknown): v is string => text(v) && isoDate(v)
const productKeys = ['productId', 'sku', 'variationId', 'name', 'variation'] as const
const productFields = (r: Record<string, unknown>) => productKeys.every(k => optionalText(r[k]))
const pick = (r: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter(k => r[k] !== undefined).map(k => [k, r[k]]))
function collection(value: unknown, valid: (r: Record<string, unknown>) => boolean, keys: string[]) {
  if (!Array.isArray(value)) throw new Error('Koleksi backup tidak valid.')
  return value.map((r: unknown) => {
    if (!record(r) || !valid(r)) throw new Error('Backup memuat baris yang tidak valid.')
    return pick(r, keys)
  })
}
function restoreIncomeDetails(value: unknown) {
  if (value === undefined) return undefined
  if (!record(value) || !['Order', 'Sku'].includes(String(value.level)) || !day(value.orderDate) || !integer(value.gross) || !integer(value.payout) || !numericRecord(value.components) || ![value.application, ...productKeys.map(key => value[key]), value.lineId].every(optionalText)) throw new Error('Rincian Penghasilan dalam backup tidak valid.')
  return pick(value, ['level', 'orderDate', 'gross', 'payout', 'components', 'application', ...productKeys, 'lineId'])
}
function restoreShopeeOptions(value: unknown) {
  if (value === undefined) return undefined
  if (!record(value) || !optionalBoolean(value.estimateUnits) || !optionalBoolean(value.includeAdjustments) || (value.importNotes !== undefined && (!Array.isArray(value.importNotes) || !value.importNotes.every(text)))) throw new Error('Opsi Shopee dalam backup tidak valid.')
  return {
    estimateUnits: value.estimateUnits, includeAdjustments: value.includeAdjustments, importNotes: value.importNotes,
    adjustments: value.adjustments === undefined ? undefined : collection(value.adjustments, r => text(r.name) && integer(r.amount) && [r.date, r.periodStart, r.periodEnd].every(v => v === undefined || day(v)) && optionalText(r.order) && optionalText(r.reference), ['date', 'order', 'reference', 'name', 'amount', 'periodStart', 'periodEnd']),
    supportingChecks: value.supportingChecks === undefined ? undefined : collection(value.supportingChecks, r =>
      (r.worksheet === 'Seller Fee' || r.worksheet === 'Shipping Fee Discrepancy') &&
      [r.periodStart, r.periodEnd].every(v => v === undefined || day(v)) && optionalInt(r.amount), ['worksheet', 'periodStart', 'periodEnd', 'amount']),
    checks: value.checks === undefined ? undefined : collection(value.checks, r => day(r.periodStart) && day(r.periodEnd) && optionalInt(r.gross) && optionalInt(r.payout), ['periodStart', 'periodEnd', 'gross', 'payout']),
  }
}
const validKind = (value: unknown): value is Kind => typeof value === 'string' && Object.hasOwn(labels, value)
const validMonth = (value: unknown) => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
const validCounts = (value: unknown) => value === undefined || record(value) &&
  ['added', 'duplicates', 'updated', 'failed', 'conflicts'].every(key => nonnegative(value[key]))
const validImport = (row: Record<string, unknown>) => text(row.filename) && nonnegative(row.rows) &&
  [row.from, row.to].every(v => v === undefined || day(v)) && optionalText(row.id) && optionalText(row.importedAt) && validCounts(row.counts)
const importFields = ['filename', 'rows', 'from', 'to', 'id', 'importedAt', 'counts']
function restoreExpenses(value: unknown, shared = false): Expense[] {
  return collection(value, r => text(r.id) && day(r.date) && text(r.name) && nonnegative(r.amount) &&
    (r.category === undefined || expenseCategories.some(category => category === r.category)) &&
    (r.classification === undefined || typeof r.classification === 'string' && Object.hasOwn(expenseClasses, r.classification)) &&
    (r.type === undefined || r.type === 'fixed' || r.type === 'variable') &&
    (r.status === undefined || r.status === 'paid' || r.status === 'unpaid') &&
    optionalText(r.note) && optionalBoolean(r.tax) && optionalBoolean(r.recurring) &&
    (r.recurrenceId === undefined && r.recurrenceMonth === undefined || text(r.recurrenceId) && validMonth(r.recurrenceMonth)) &&
    (shared ? Array.isArray(r.sharedWith) && r.sharedWith.length > 0 && r.sharedWith.every(text) &&
      new Set(r.sharedWith).size === r.sharedWith.length : r.sharedWith === undefined),
  ['id', 'date', 'name', 'amount', 'category', 'classification', 'type', 'status', 'note', 'tax',
    'recurring', 'recurrenceId', 'recurrenceMonth', 'sharedWith']) as Expense[]
}
function restoreReportImports(value: unknown) {
  if (value === undefined) return undefined
  if (!record(value)) throw new Error('Riwayat impor dalam backup tidak valid.')
  return Object.fromEntries(['orders', 'income', 'ads', 'balance'].filter(key => value[key] !== undefined).map(key => [
    key, collection(value[key], validImport, importFields),
  ]))
}
function restoreRows(s: Record<string, unknown>) {
  return {
      orders: collection(s.orders, r => text(r.order) && day(r.date) && integer(r.revenue) && optionalUnits(r.quantity) && optionalUnits(r.returned) && optionalUnits(r.restocked) && !(nonnegative(r.restocked) && r.restocked > (nonnegative(r.returned) ? r.returned : 0)) && !(nonnegative(r.quantity) && nonnegative(r.returned) && r.returned > r.quantity) && optionalText(r.status) && optionalText(r.lineId) && optionalText(r.parentSku) && optionalText(r.returnStatus) && (r.completedAt === undefined || day(r.completedAt)) && optionalInt(r.originalPrice) && optionalInt(r.salePrice) && productFields(r), [...productKeys, 'order', 'date', 'revenue', 'quantity', 'returned', 'restocked', 'status', 'lineId', 'parentSku', 'returnStatus', 'completedAt', 'originalPrice', 'salePrice']),
      income: collection(s.income, r => text(r.order) && day(r.date) && integer(r.fees) && optionalInt(r.refund) && optionalInt(r.autoAds) && optionalText(r.entryId), ['order', 'date', 'fees', 'refund', 'autoAds', 'entryId', 'shopee']).map(row => ({ ...row, shopee: restoreIncomeDetails(row.shopee) })),
      ads: collection(s.ads, r => day(r.date) && finite(r.spend) && optionalNumber(r.attributed) && optionalText(r.entryId) && (r.periodEnd === undefined || day(r.periodEnd) && r.periodEnd >= r.date) && optionalNumber(r.directGmv) && optionalBoolean(r.spendMissing) && optionalText(r.adStatus) && optionalText(r.adType) && (r.adMetrics === undefined || numericRecord(r.adMetrics)) && productFields(r), [...productKeys, 'date', 'spend', 'attributed', 'entryId', 'periodEnd', 'directGmv', 'spendMissing', 'adStatus', 'adType', 'adMetrics']),
      balance: collection(s.balance ?? [], r => day(r.date) && integer(r.amount) && typeof r.kind === 'string' &&
        ['topup_manual','topup_auto','topup_income','free_roas','bonus','ad_spend','refund','other'].includes(r.kind) &&
        optionalText(r.description) && optionalInt(r.balanceBefore) && optionalInt(r.balanceAfter) && optionalText(r.entryId) &&
        (r.periodEnd === undefined || day(r.periodEnd)), ['date','kind','amount','description','balanceBefore','balanceAfter','entryId','periodEnd']),
  } as { orders: Store['orders']; income: Store['income']; ads: Store['ads']; balance: AdBalance[] }
}
function restoreArchive(value: unknown): ImportArchive | undefined {
  if (value === undefined) return undefined
  if (!record(value) || !record(value.baseline) || !record(value.baseline.rows) || !Array.isArray(value.batches) ||
    (value.ignoredLegacyAds !== undefined && (!Array.isArray(value.ignoredLegacyAds) || !value.ignoredLegacyAds.every(text)))) {
    throw new Error('Arsip laporan dalam backup tidak valid.')
  }
  const batches = value.batches.map((batch: unknown) => {
    if (!record(batch) || !validKind(batch.kind) || !record(batch.info) || !text(batch.info.id) || !validImport(batch.info) ||
      !optionalBoolean(batch.excluded) || batch.excluded && batch.kind !== 'ads') throw new Error('Berkas arsip dalam backup tidak valid.')
    const rows = restoreRows({ orders: [], income: [], ads: [], [batch.kind]: batch.rows })[batch.kind]
    return { kind: batch.kind, info: pick(batch.info, importFields), rows, options: restoreShopeeOptions(batch.options), excluded: batch.excluded }
  }) as ImportArchive['batches']
  if (new Set(batches.map(batch => batch.info.id)).size !== batches.length) throw new Error('ID laporan duplikat dalam backup.')
  return {
    baseline: { rows: restoreRows(value.baseline.rows), history: restoreReportImports(value.baseline.history), options: restoreShopeeOptions(value.baseline.options) } as ImportArchive['baseline'],
    batches, ignoredLegacyAds: value.ignoredLegacyAds as string[] | undefined,
  }
}
export function restore(value: unknown): State {
  if (!record(value) || value.version !== 1 || !record(value.state) || !Array.isArray(value.state.stores) || typeof value.state.active !== 'string') throw new Error('Format backup tidak valid.')
  const active = value.state.active
  const stores = value.state.stores.map((s: unknown) => {
    if (!record(s) || !text(s.id) || !text(s.name) || !optionalUnits(s.targetProfitPerUnit) || (s.adMappings !== undefined && (!record(s.adMappings) || !Object.values(s.adMappings).every(text)))) throw new Error('Identitas toko dalam backup tidak valid.')
    const adTax = s.adTax === undefined ? undefined : s.adTax
    if (adTax !== undefined && (!record(adTax) || !optionalNumber(adTax.rate) || typeof adTax.costIncludesVat !== 'boolean' ||
      (adTax.actualVat !== undefined && !integer(adTax.actualVat)))) throw new Error('Pengaturan PPN iklan dalam backup tidak valid.')
    const confirmed = s.operatingExpenseConfirmedPeriods
    if (confirmed !== undefined && (!Array.isArray(confirmed) || !confirmed.every(period =>
      record(period) && typeof period.from === 'string' && typeof period.to === 'string' &&
      isoDate(period.from) && isoDate(period.to) && period.from <= period.to))) throw new Error('Konfirmasi biaya operasional dalam backup tidak valid.')
    const restoredRows = restoreRows(s)
    return {
      id: s.id, name: s.name, targetProfitPerUnit: s.targetProfitPerUnit, adMappings: s.adMappings,
      operatingExpenseConfirmedPeriods: confirmed,
      adTax: adTax === undefined ? undefined : { rate: adTax.rate, costIncludesVat: adTax.costIncludesVat, actualVat: adTax.actualVat },
      adBalances: restoredRows.balance, reportImports: restoreReportImports(s.reportImports), shopee: restoreShopeeOptions(s.shopee),
      ...restoredRows, importArchive: restoreArchive(s.importArchive),
      costs: collection(s.costs, r => productFields(r) && [r.productId, r.sku, r.variationId].some(text) && nonnegative(r.cost), [...productKeys, 'cost']),
      expenses: restoreExpenses(s.expenses),
    } as unknown as Store
  })
  if (new Set(stores.map(s => s.id)).size !== stores.length) throw new Error('ID toko duplikat dalam backup.')
  const sharedExpenses = value.state.sharedExpenses === undefined ? undefined : restoreExpenses(value.state.sharedExpenses, true)
  return { stores, active: stores.some(s => s.id === active) ? active : stores[0]?.id ?? '', sharedExpenses }
}
export async function excel(report: Report, summary: [string, string][], context: string, reports: BusinessReportTable[] = []) {
  const XLSX = await import('xlsx')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[spreadsheetValue(context)], ...summary.map(row => row.map(spreadsheetValue)), ...report.warnings.map(w => ['Catatan', spreadsheetValue(w)])]), 'Ringkasan')
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(report.products.map(p => spreadsheetRow({
    Produk: p.name, 'Product ID': p.productId, SKU: p.sku, Variasi: p.variation, 'Variation ID': p.variationId, Unit: p.units, 'Unit aktual': p.actualUnits, 'Unit estimasi': p.estimatedUnits, 'Unit dipesan tercatat': p.orderedUnits, 'Unit retur tercatat': p.returnedUnits, 'Unit membebani HPP': p.hppUnits,
    Omzet: p.revenue, Refund: p.refund, Potongan: p.platformFees, 'Persentase potongan': p.feeRate, Iklan: p.ads,
    'Alokasi produk': p.isProduct ? 'Produk teridentifikasi' : 'Belum teralokasi', 'Iklan langsung': p.directAds, 'Iklan estimasi': p.estimatedAds,
    'HPP per unit': p.cost, 'Total HPP': p.cost === undefined || p.costIncomplete || p.unitIncomplete ? undefined : p.hpp,
    'Biaya operasional dialokasikan': report.expenseKnown && p.isProduct ? p.allocatedExpense : undefined,
    'Keuntungan sebelum iklan': p.afterAdsPerUnit === null ? undefined : p.contribution,
    'Keuntungan setelah iklan': p.afterAdsPerUnit === null ? undefined : p.afterAds,
    'Keuntungan per unit': p.afterAdsPerUnit, Margin: p.afterAdsMargin, 'Blended ROAS': p.blendedRoas,
    'Break-even blended ROAS': p.breakEven, 'Target blended ROAS': p.targetRoas, 'Batas biaya iklan': p.maxAdSpend,
    'Status target': p.targetStatus, 'Status angka keuntungan': p.afterAdsPerUnit === null ? 'DATA BELUM LENGKAP'
      : p.estimated || report.netStatus !== 'complete' ? 'ESTIMASI' : 'AKTUAL',
  }))), 'Produk')
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(report.products.filter(p => p.performance.spend !== undefined || p.ads !== 0).map(p => spreadsheetRow({
    Produk: p.name, 'Product ID': p.productId, SKU: p.sku, Variasi: p.variation,
    Impresi: p.performance.views, Klik: p.performance.clicks, CTR: p.performance.ctr, CPC: p.performance.cpc,
    Konversi: p.performance.conversions, 'Rasio konversi': p.performance.conversionRate, 'Biaya per konversi': p.performance.costPerConversion,
    'Produk terjual dari iklan': p.performance.sold, Biaya: p.performance.spend, 'Omzet teratribusi': p.performance.attributed,
    'GMV langsung': p.performance.directGmv, 'ROAS iklan Shopee': p.adRoas, 'ROAS langsung Shopee': p.performance.directRoas,
    'Blended ROAS': p.blendedRoas, 'Break-even blended ROAS': p.breakEven, 'Target blended ROAS': p.targetRoas,
    'Batas biaya iklan': p.maxAdSpend, 'Estimasi laba teratribusi': p.attributedProfit,
    Evaluasi: p.adEvaluation, Rekomendasi: p.recommendation,
  }))), 'Iklan')
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(report.daily.map(r => spreadsheetRow({ Tanggal: r.date, Omzet: r.revenue, Potongan: r.fees, Iklan: r.ads, HPP: r.hpp, Keuntungan: r.profit }))), 'Harian')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Belum cocok'], ...report.unmatched.map(x => [spreadsheetValue(x)])]), 'Rekonsiliasi')
  if (report.feeBreakdown.length) XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(report.feeBreakdown.map(row => spreadsheetRow({ Kategori: report.feeCategories[row.name], Komponen: row.name, 'Nilai bertanda': row.amount }))), 'Rincian Shopee')
  appendBusinessSheets(XLSX, book, reports, context)
  XLSX.writeFile(book, 'LaporanKeuntungan.xlsx')
}
export async function pdf(report: Report, summary: [string, string][], context: string, reports: BusinessReportTable[] = []) {
  const lines = [
    context, ...summary.map(([label, val]) => `${label}  ${val}`), ...report.warnings,
    '', 'Analisis produk',
    ...report.products.map(p => `${[p.name, p.sku, p.productId, p.variationId].filter(Boolean).join(' / ') || 'Produk tanpa identitas'} | ${p.units} unit | Omzet ${money(p.revenue)} | Potongan ${money(p.fees)} | Iklan ${money(p.ads)} | HPP ${p.dataIncomplete ? '—' : money(p.hpp)} | Keuntungan setelah iklan ${p.afterAdsPerUnit === null ? 'DATA BELUM LENGKAP' : `${money(p.afterAds)} (${p.estimated || report.netStatus !== 'complete' ? 'ESTIMASI' : 'AKTUAL'})`} | ${p.targetStatus}`),
    '', 'Rekonsiliasi', ...report.unmatched, ...reports.flatMap(tableLines),
  ]
  await writePdf('LaporanKeuntungan', lines, 'LaporanKeuntungan.pdf')
}

function appendBusinessSheets(XLSX: typeof import('xlsx'), book: import('xlsx').WorkBook, tables: BusinessReportTable[], context: string) {
  for (const table of tables) {
    const rows = [[spreadsheetValue(context)], ...(table.notes ?? []).map(note => [spreadsheetValue(note)]), table.headers.map(spreadsheetValue), ...table.rows.map(row => row.map(spreadsheetValue))]
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), table.name)
  }
}
const tableLines = (table: BusinessReportTable) => [
  '', table.name, ...(table.notes ?? []), table.headers.join(' | '),
  ...table.rows.map(row => row.map((value, index) => {
    if (value === undefined) return '—'
    if (typeof value !== 'number') return value
    return table.headers[index].includes('(Rp)') || row[1] === 'Rp' ? money(value) : value.toLocaleString('id-ID', { maximumFractionDigits: 2 })
  }).join(' | ')),
]
export async function exportBusiness(tables: BusinessReportTable[], format: 'xlsx' | 'pdf', context: string) {
  const name = tables.length === 1 ? tables[0].name.toLowerCase().replaceAll(' ', '-') : 'laporan-bisnis'
  if (format === 'pdf') {
    await writePdf('LaporanKeuntungan', [context, ...tables.flatMap(tableLines)], `${name}.pdf`)
    return
  }
  const XLSX = await import('xlsx')
  const book = XLSX.utils.book_new()
  appendBusinessSheets(XLSX, book, tables, context)
  XLSX.writeFile(book, `${name}.xlsx`)
}

async function writePdf(title: string, lines: string[], filename: string) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF()
  doc.setFontSize(20)
  doc.text(title, 16, 22)
  doc.setFontSize(11)
  let y = 34
  for (const line of lines) {
    for (const part of doc.splitTextToSize(line.replace(/[–—]/g, '-').replace(/×/g, 'x'), 175) as string[]) {
      if (y > 280) { doc.addPage(); y = 18 }
      doc.text(part, 16, y)
      y += 7
    }
  }
  doc.save(filename)
}
