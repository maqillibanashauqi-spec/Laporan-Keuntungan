import { analyze, type Range } from './engine'
import { sharedExpensesFor } from './expenses'
import { isoDate, type Expense, type Store } from './model'

export type Report = ReturnType<typeof analyze>
export type Period = { from: string; to: string }
export const available = (value: number | null | undefined) => value === null || value === undefined ? undefined : value
const divide = (value: number, base: number) => base > 0 ? value / base : undefined
const dayLength = 86400000
const calendarDate = (time: number) => new Date(time).toISOString().slice(0, 10)

export function previousPeriod(period: Period): Period {
  const start = Date.parse(period.from)
  const end = Date.parse(period.to)
  return { from: calendarDate(2 * start - end - dayLength), to: calendarDate(start - dayLength) }
}

export function comparisonPeriods(report: Report, range: Range, baseline: Period) {
  const from = range.from || report.daily.find(day => day.revenue !== 0 || day.fees !== 0)?.date
  const to = range.to || report.daily.filter(day => day.revenue !== 0 || day.fees !== 0).at(-1)?.date
  if (!from || !to || !isoDate(from) || !isoDate(to) || from > to) return undefined
  const current = { from, to }
  const custom = Boolean(baseline.from || baseline.to)
  if (!custom) {
    // The application date parser accepts four-digit calendar years.
    const previous = previousPeriod(current)
    return isoDate(previous.from) && isoDate(previous.to) ? { current, baseline: previous } : undefined
  }
  if (!isoDate(baseline.from) || !isoDate(baseline.to) || baseline.from > baseline.to) return undefined
  return { current, baseline }
}

export function periodPerformance(current: Report, baseline: Report) {
  const read = (report: Report) => {
    const hasSales = report.netStatus !== 'unavailable'
    const p = report.profitLoss
    return [
      ['Omzet kotor', hasSales ? p.grossSales : undefined, 'rupiah'],
      ['Pesanan', hasSales ? report.orders : undefined, 'unit'],
      ['Unit penjualan bersih', hasSales && !report.unknownUnits ? report.units : undefined, 'unit'],
      ['Biaya iklan', p.ads, 'rupiah'],
      ['Biaya operasional', p.operatingExpense, 'rupiah'],
      ['Keuntungan penjualan', available(report.profitability.afterAds === null ? null : report.profit), 'rupiah'],
      ['Laba operasional', p.operatingProfit, 'rupiah'],
      ['Laba bersih', p.net, 'rupiah'],
      ['Margin penjualan', report.profitability.afterAds === null ? undefined : available(report.margin), 'percent'],
      ['Margin bersih', p.net === undefined ? undefined : available(report.netMargin), 'percent'],
      ['Blended ROAS', report.roasStatus === 'unavailable' ? undefined : available(report.roas), 'ratio'],
    ] as const
  }
  const earlier = read(baseline)
  return read(current).map(([label, a, type], i) => {
    const b = earlier[i][1]
    const difference = a === undefined || b === undefined ? undefined : a - b
    return { label, type, current: a, previous: b, difference,
      relative: difference === undefined || b === undefined || b <= 0 || type === 'percent' ? undefined : difference / b }
  })
}

export function consolidatedAnalysis(stores: Store[], shared: Expense[], range: Range) {
  const entries = stores.map(store => {
    const allocated = sharedExpensesFor(shared, store.id)
    return { id: store.id, name: store.name, report: analyze(store, range, allocated),
      allocated: allocated.filter(row => (!range.from || row.date >= range.from) && (!range.to || row.date <= range.to))
        .reduce((sum, row) => sum + row.amount, 0) }
  })
  const totals = entries.reduce((total, { report, allocated }) => ({
    grossSales: total.grossSales + report.profitLoss.grossSales,
    netSales: total.netSales + report.profitLoss.netSales, orders: total.orders + report.orders,
    units: total.units + report.units, estimatedUnits: total.estimatedUnits + report.estimatedUnits,
    ads: total.ads + report.ads, hpp: total.hpp + report.hpp, expense: total.expense + report.expense,
    salesProfit: total.salesProfit + report.profit, operatingProfit: total.operatingProfit + report.net + (report.profitLoss.nonOperating ?? 0) + (report.profitLoss.tax ?? 0),
    net: total.net + report.net, shared: total.shared + allocated,
  }), { grossSales: 0, netSales: 0, orders: 0, units: 0, estimatedUnits: 0, ads: 0, hpp: 0, expense: 0, salesProfit: 0, operatingProfit: 0, net: 0, shared: 0 })
  const sourceShared = new Map(shared.filter(row => (!range.from || row.date >= range.from) && (!range.to || row.date <= range.to)).map(row => [row.id, row]))
  const unallocatedShared = [...sourceShared.values()].reduce((sum, row) => sum + row.amount, 0) - totals.shared
  const complete = entries.length > 0 && entries.every(({ report }) => report.netStatus === 'complete') && unallocatedShared === 0
  const comparable = entries.length > 0 && entries.every(({ report }) => report.comparablePeriods && (report.roasStatus === 'complete' || report.ads === 0 && report.netStatus === 'complete'))
  return { ...totals, entries, unallocatedShared, complete, comparable, margin: divide(totals.net, totals.netSales),
    blendedRoas: comparable ? divide(totals.grossSales, totals.ads) : undefined }
}

export function salesTrend(report: Report, granularity: 'daily' | 'monthly') {
  const keyFor = (day: string) => granularity === 'monthly' ? day.slice(0, 7) : day
  const buckets = new Map<string, { date: string; revenue: number; profit: number; ads: number; unavailable: boolean }>()
  function bucket(key: string) {
    const entry = buckets.get(key) ?? { date: key, revenue: 0, profit: 0, ads: 0, unavailable: false }
    buckets.set(key, entry)
    return entry
  }
  for (const day of report.daily) {
    const entry = bucket(keyFor(day.date))
    entry.revenue += day.revenue
    entry.profit += day.profit
    entry.ads += day.ads
  }
  for (const period of report.aggregateAds) {
    const first = keyFor(period.from)
    const last = keyFor(period.to)
    if (first === last && !period.incomplete) {
      const entry = bucket(first)
      entry.ads += period.spend
      entry.profit -= period.spend
    } else {
      for (const entry of buckets.values()) if (entry.date >= first && entry.date <= last) entry.unavailable = true
    }
  }
  for (const date of report.incompleteDailyAds) bucket(keyFor(date)).unavailable = true
  const hasKnownAds = report.adCount > 0 || report.ads !== 0
  return [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date)).map(day => ({
    date: day.date, revenue: day.revenue, ads: day.unavailable || !hasKnownAds ? null : day.ads,
    profit: day.unavailable || !hasKnownAds ? null : day.profit, margin: day.unavailable || !hasKnownAds ? null : divide(day.profit, day.revenue) ?? null,
  }))
}

export function expenseComposition(expenses: Expense[]) {
  const categories = new Map<string, number>()
  for (const row of expenses) {
    const classification = row.classification ?? 'operating'
    if (classification !== 'operating' && classification !== 'nonOperating') continue
    const name = classification === 'operating' ? row.category ?? 'Biaya lainnya' : row.tax ? 'Pajak usaha' : 'Non-operasional'
    categories.set(name, (categories.get(name) ?? 0) + row.amount)
  }
  return [...categories].map(([name, value]) => ({ name, value })).filter(row => row.value > 0).sort((a, b) => b.value - a.value)
}

export function dataQuality(report: Report) {
  const hppMissing = report.products.filter(p => p.isProduct && p.hppUnits > 0 && (p.costIncomplete || p.cost === undefined)).length
  const incomeMismatch = report.summaryChecks.filter(row => row.grossDifference || row.payoutDifference).length
  const summaryMissing = Boolean(report.shopee?.orderRows && !report.summaryChecks.some(row => row.grossDifference !== undefined && row.payoutDifference !== undefined))
  const noSales = report.netStatus === 'unavailable'
  const findings = [
    { active: noSales, title: 'Penjualan belum tersedia', detail: 'Belum ada transaksi penjualan yang dapat dianalisis pada periode ini.', action: 'Impor Pesanan dan Penghasilan atau periksa filter tanggal.', tab: 'import' },
    { active: !noSales && report.profitLoss.marketplace === undefined, title: 'Potongan Shopee belum lengkap', detail: 'Sebagian omzet belum memiliki biaya marketplace yang dapat dipakai.', action: 'Impor Penghasilan dan periksa nomor pesanan atau pemetaan kolom potongan.', tab: 'import' },
    { active: hppMissing > 0, title: 'HPP belum lengkap', detail: `${hppMissing} produk yang membebani HPP masih memiliki biaya yang kosong.`, action: 'Lengkapi biaya per SKU atau variasi di Database HPP.', tab: 'costs' },
    { active: report.unknownUnits || report.estimatedUnits > 0, title: 'Unit perlu verifikasi', detail: `${report.estimatedUnits} unit estimasi. ${report.unknownUnits ? 'Sebagian unit belum diketahui.' : ''}`, action: 'Impor Pesanan dengan ID baris, variasi, jumlah, dan retur.', tab: 'import' },
    { active: !report.adCount || !report.comparablePeriods, title: 'Cakupan biaya iklan', detail: report.adCount ? 'Periode iklan dan penjualan berbeda.' : 'Laporan iklan belum tersedia pada periode ini.', action: 'Gunakan laporan iklan dan Penghasilan dengan cakupan yang sama. Setujui satu sumber jika agregat beririsan.', tab: 'import' },
    { active: !report.expenseKnown, title: 'Biaya operasional belum dicatat', detail: 'Laba bersih belum dapat ditetapkan.', action: 'Tambahkan biaya tambahan yang berlaku, termasuk Rp0 jika telah dikonfirmasi.', tab: 'expenses' },
    { active: incomeMismatch > 0 || summaryMissing || report.orderSkuChecks.groups > 0 || report.unmatched.length > 0 || report.reconciliation.difference !== 0, title: 'Rekonsiliasi perlu ditinjau', detail: `${report.unmatched.length} catatan belum cocok; ${incomeMismatch} pemeriksaan Summary berselisih. ${summaryMissing ? 'Pembanding Summary belum lengkap.' : ''}`, action: 'Bandingkan nilai sumber dengan perhitungan dan lengkapi sampel yang sudah disanitasi.', tab: 'reconciliation' },
    { active: report.warnings.some(note => note.includes('Status masuk kembali ke stok')), title: 'Retur belum dikonfirmasi masuk stok', detail: 'HPP tetap dibebankan untuk unit yang belum tercatat kembali ke stok.', action: 'Lengkapi kolom Unit Kembali ke Stok di laporan Pesanan.', tab: 'import' },
    { active: report.adSummary.spend === undefined && report.adCount > 0, title: 'Nominal iklan belum lengkap', detail: 'Sebagian baris iklan tidak memiliki nilai biaya yang terbaca.', action: 'Periksa kolom Biaya dan format angka pada file Iklan.', tab: 'import' },
    { active: report.pendingAdjustment, title: 'Adjustment belum dikonfirmasi', detail: 'Penyesuaian mandiri masih menunggu pemeriksaan.', action: 'Periksa referensi Adjustment terhadap dana cair sebelum menyertakannya.', tab: 'reconciliation' },
    { active: report.reconciliation.unallocatedAds > 0, title: 'Iklan belum teralokasi', detail: 'Biaya sudah termasuk total toko, tetapi sebagian masih tanpa produk.', action: 'Cocokkan Product ID atau SKU di pemetaan biaya iklan.', tab: 'ads' },
  ] as const
  return findings.filter(finding => finding.active)
}
