import Papa from 'papaparse'
import { isoDate, hasIdentity, money, type Cost, type Store } from './model'
import type { State } from './storage'
import type { analyze } from './engine'
type Report = ReturnType<typeof analyze>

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
  const csv = Papa.parse<Record<string, string>>(await file.text(), { header: true, skipEmptyLines: 'greedy' })
  if (csv.errors.some(e => e.type !== 'Delimiter') || !csv.meta.fields?.includes('cost')) throw new Error('Gunakan template CSV HPP yang diekspor dari aplikasi.')
  return csv.data.map((r, i): Cost => {
    const product = { productId: r.productId?.trim(), sku: r.sku?.trim(), variationId: r.variationId?.trim(), name: r.name?.trim(), variation: r.variation?.trim() }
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
  if (!record(value) || !['Order', 'Sku'].includes(String(value.level)) || !day(value.orderDate) || !integer(value.gross) || !integer(value.payout) || !numericRecord(value.components) || ![value.application, value.productId, value.name].every(optionalText)) throw new Error('Rincian Penghasilan dalam backup tidak valid.')
  return pick(value, ['level', 'orderDate', 'gross', 'payout', 'components', 'application', 'productId', 'name'])
}
function restoreShopeeOptions(value: unknown) {
  if (value === undefined) return undefined
  if (!record(value) || !optionalBoolean(value.estimateUnits) || !optionalBoolean(value.includeAdjustments) || (value.importNotes !== undefined && (!Array.isArray(value.importNotes) || !value.importNotes.every(text)))) throw new Error('Opsi Shopee dalam backup tidak valid.')
  return {
    estimateUnits: value.estimateUnits, includeAdjustments: value.includeAdjustments, importNotes: value.importNotes,
    adjustments: value.adjustments === undefined ? undefined : collection(value.adjustments, r => text(r.name) && integer(r.amount) && [r.date, r.periodStart, r.periodEnd].every(v => v === undefined || day(v)) && optionalText(r.order) && optionalText(r.reference), ['date', 'order', 'reference', 'name', 'amount', 'periodStart', 'periodEnd']),
    checks: value.checks === undefined ? undefined : collection(value.checks, r => day(r.periodStart) && day(r.periodEnd) && optionalInt(r.gross) && optionalInt(r.payout), ['periodStart', 'periodEnd', 'gross', 'payout']),
  }
}
function restoreReportImports(value: unknown) {
  if (value === undefined) return undefined
  if (!record(value)) throw new Error('Riwayat impor dalam backup tidak valid.')
  return Object.fromEntries(['orders', 'income', 'ads'].filter(key => value[key] !== undefined).map(key => [
    key, collection(value[key], row => text(row.filename) && nonnegative(row.rows) && [row.from, row.to].every(v => v === undefined || day(v)), ['filename', 'rows', 'from', 'to']),
  ]))
}
export function restore(value: unknown): State {
  if (!record(value) || value.version !== 1 || !record(value.state) || !Array.isArray(value.state.stores) || typeof value.state.active !== 'string') throw new Error('Format backup tidak valid.')
  const active = value.state.active
  const stores = value.state.stores.map((s: unknown) => {
    if (!record(s) || !text(s.id) || !text(s.name) || !optionalUnits(s.targetProfitPerUnit) || (s.adMappings !== undefined && (!record(s.adMappings) || !Object.values(s.adMappings).every(text)))) throw new Error('Identitas toko dalam backup tidak valid.')
    return {
      id: s.id, name: s.name, targetProfitPerUnit: s.targetProfitPerUnit, adMappings: s.adMappings, reportImports: restoreReportImports(s.reportImports), shopee: restoreShopeeOptions(s.shopee),
      orders: collection(s.orders, r => text(r.order) && day(r.date) && integer(r.revenue) && optionalUnits(r.quantity) && optionalUnits(r.returned) && !(nonnegative(r.quantity) && nonnegative(r.returned) && r.returned > r.quantity) && optionalText(r.status) && optionalText(r.lineId) && optionalText(r.parentSku) && optionalText(r.returnStatus) && (r.completedAt === undefined || day(r.completedAt)) && optionalInt(r.originalPrice) && optionalInt(r.salePrice) && productFields(r), [...productKeys, 'order', 'date', 'revenue', 'quantity', 'returned', 'status', 'lineId', 'parentSku', 'returnStatus', 'completedAt', 'originalPrice', 'salePrice']),
      income: collection(s.income, r => text(r.order) && day(r.date) && integer(r.fees) && optionalInt(r.refund) && optionalInt(r.autoAds) && optionalText(r.entryId), ['order', 'date', 'fees', 'refund', 'autoAds', 'entryId', 'shopee']).map(row => ({ ...row, shopee: restoreIncomeDetails(row.shopee) })),
      ads: collection(s.ads, r => day(r.date) && finite(r.spend) && optionalNumber(r.attributed) && optionalText(r.entryId) && (r.periodEnd === undefined || day(r.periodEnd) && r.periodEnd >= r.date) && optionalNumber(r.directGmv) && optionalBoolean(r.spendMissing) && optionalText(r.adStatus) && optionalText(r.adType) && (r.adMetrics === undefined || numericRecord(r.adMetrics)) && productFields(r), [...productKeys, 'date', 'spend', 'attributed', 'entryId', 'periodEnd', 'directGmv', 'spendMissing', 'adStatus', 'adType', 'adMetrics']),
      costs: collection(s.costs, r => productFields(r) && [r.productId, r.sku, r.variationId].some(text) && nonnegative(r.cost), [...productKeys, 'cost']),
      expenses: collection(s.expenses, r => text(r.id) && day(r.date) && text(r.name) && nonnegative(r.amount), ['id', 'date', 'name', 'amount']),
    } as Store
  })
  if (new Set(stores.map(s => s.id)).size !== stores.length) throw new Error('ID toko duplikat dalam backup.')
  return { stores, active: stores.some(s => s.id === active) ? active : stores[0]?.id ?? '' }
}
export async function excel(report: Report, summary: [string, string][], context: string) {
  const XLSX = await import('xlsx')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[context], ...summary, ...report.warnings.map(w => ['Catatan', w])]), 'Ringkasan')
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(report.products.map(p => ({
    Produk: p.name, 'Product ID': p.productId, SKU: p.sku, Variasi: p.variation, 'Variation ID': p.variationId, Unit: p.units, 'Unit aktual': p.actualUnits, 'Unit estimasi': p.estimatedUnits,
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
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(report.products.filter(p => p.performance.spend !== undefined || p.ads !== 0).map(p => ({
    Produk: p.name, 'Product ID': p.productId, SKU: p.sku, Variasi: p.variation,
    Impresi: p.performance.views, Klik: p.performance.clicks, CTR: p.performance.ctr, CPC: p.performance.cpc,
    Konversi: p.performance.conversions, 'Rasio konversi': p.performance.conversionRate, 'Biaya per konversi': p.performance.costPerConversion,
    'Produk terjual dari iklan': p.performance.sold, Biaya: p.performance.spend, 'Omzet teratribusi': p.performance.attributed,
    'GMV langsung': p.performance.directGmv, 'ROAS iklan Shopee': p.adRoas, 'ROAS langsung Shopee': p.performance.directRoas,
    'Blended ROAS': p.blendedRoas, 'Break-even blended ROAS': p.breakEven, 'Target blended ROAS': p.targetRoas,
    'Batas biaya iklan': p.maxAdSpend, 'Estimasi laba teratribusi': p.attributedProfit,
    Evaluasi: p.adEvaluation, Rekomendasi: p.recommendation,
  }))), 'Iklan')
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(report.daily.map(r => ({ Tanggal: r.date, Omzet: r.revenue, Potongan: r.fees, Iklan: r.ads, HPP: r.hpp, Keuntungan: r.profit }))), 'Harian')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Belum cocok'], ...report.unmatched.map(x => [x])]), 'Rekonsiliasi')
  if (report.feeBreakdown.length) XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(report.feeBreakdown.map(row => ({ Kategori: report.feeCategories[row.name], Komponen: row.name, 'Nilai bertanda': row.amount }))), 'Rincian Shopee')
  XLSX.writeFile(book, 'LaporanKeuntungan.xlsx')
}
export async function pdf(report: Report, summary: [string, string][], context: string) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF()
  doc.setFontSize(20)
  doc.text('LaporanKeuntungan', 16, 22)
  doc.setFontSize(11)
  let y = 34
  const lines = [
    context, ...summary.map(([label, val]) => `${label}  ${val}`), ...report.warnings,
    '', 'Analisis produk',
    ...report.products.map(p => `${[p.name, p.sku, p.productId, p.variationId].filter(Boolean).join(' / ') || 'Produk tanpa identitas'} | ${p.units} unit | Omzet ${money(p.revenue)} | Potongan ${money(p.fees)} | Iklan ${money(p.ads)} | HPP ${p.dataIncomplete ? '—' : money(p.hpp)} | Keuntungan setelah iklan ${p.afterAdsPerUnit === null ? 'DATA BELUM LENGKAP' : `${money(p.afterAds)} (${p.estimated || report.netStatus !== 'complete' ? 'ESTIMASI' : 'AKTUAL'})`} | ${p.targetStatus}`),
    '', 'Rekonsiliasi', ...report.unmatched,
  ]
  for (const line of lines) {
    for (const part of doc.splitTextToSize(line.replace(/[–—]/g, '-').replace(/×/g, 'x'), 175) as string[]) {
      if (y > 280) { doc.addPage(); y = 18 }
      doc.text(part, 16, y)
      y += 7
    }
  }
  doc.save('LaporanKeuntungan.pdf')
}
