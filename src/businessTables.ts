import { expenseClasses } from './model'
import { dataQuality, periodPerformance, type consolidatedAnalysis, type Period, type Report } from './businessAnalysis'

type Cell = string | number | undefined
export type BusinessReportTable = { name: string; headers: string[]; rows: Cell[][]; notes?: string[] }
export const resultLabel = (status: Report['netStatus']) => status === 'complete' ? 'Tercatat' : status === 'estimated' ? 'Estimasi' : 'Belum tersedia'
export function profitLossTable(report: Report): BusinessReportTable {
  const p = report.profitLoss
  const rows: [string, number | undefined][] = [
    ['Omzet kotor tercatat', p.grossSales], ['Diskon seller', p.sellerDiscount], ['Refund', p.refund],
    ['Penjualan bersih', p.netSales], ['HPP', p.hpp], ['Laba kotor', p.grossProfit], ['Biaya marketplace', p.marketplace],
    ['Laba sebelum iklan dan operasional', p.beforeAds], ['Biaya iklan', p.ads], ['Biaya operasional tambahan', p.operatingExpense],
    ['Kompensasi dan penyesuaian yang dikonfirmasi', p.adjustments], ['Laba operasional', p.operatingProfit],
    ['Pengeluaran non-operasional', p.nonOperating], ['Pajak tercatat', p.tax], ['Laba bersih', p.net],
  ]
  return { name: 'Laba Rugi', headers: ['Komponen', 'Nominal (Rp)', 'Status'],
    rows: rows.map(([label, number]) => {
      const value = report.netStatus === 'unavailable' && !['Biaya operasional tambahan', 'Pengeluaran non-operasional', 'Pajak tercatat', 'Biaya iklan'].includes(label)
        ? undefined : number
      return [label, value, value === undefined ? 'Belum tersedia' : resultLabel(report.netStatus === 'unavailable' ? 'complete' : report.netStatus)]
    }) }
}

export function reconciliationTable(report: Report): BusinessReportTable {
  const checks: { label: string; source?: number; calculated?: number; difference?: number; mismatch: boolean; note?: string }[] = report.summaryChecks.flatMap(item => ([
    ['Omzet Summary dan Order', item.gross, item.grossDifference],
    ['Dana cair Summary dan Order', item.payout, item.payoutDifference],
  ] as const).map(([name, calculated, difference]) => ({
    label: `${name} · ${item.periodStart} – ${item.periodEnd}`,
    source: difference === undefined ? undefined : calculated - difference, calculated, difference,
    note: difference ? 'Total worksheet Summary berbeda dari baris Order dalam periode pencairan.' : undefined, mismatch: false,
  })))
  if (!checks.length) checks.push({
    label: 'Worksheet Summary', source: undefined, calculated: report.shopee?.payout, difference: undefined,
    mismatch: false, note: 'Nominal pembanding belum ditemukan untuk periode ini.',
  })
  const remaining = [
    {
      label: 'Top-up penghasilan vs riwayat saldo',
      source: report.shopee?.autoAds,
      calculated: report.adBalance.incomeTopUp,
      difference: report.adBalance.incomeTopUp - (report.shopee?.autoAds ?? 0),
      mismatch: (report.adBalance.incomeTopUp - (report.shopee?.autoAds ?? 0)) !== 0,
      note: 'Selisih top-up belum terverifikasi. Tidak dikoreksi otomatis.',
    },
    { label: 'Adjustment yang dimasukkan ke laba', source: report.adjustmentKnown ? report.adjustment : undefined,
      calculated: report.adjustmentKnown ? report.appliedAdjustment : undefined,
      difference: report.adjustmentKnown ? report.appliedAdjustment - report.adjustment : undefined,
      mismatch: report.pendingAdjustment, note: report.possibleOverlap ? 'Referensi yang sudah muncul di Penghasilan dikeluarkan.' : report.pendingAdjustment ? 'Perlu konfirmasi bahwa penyesuaian berada di luar dana cair.' : undefined },
    ...(['Seller Fee', 'Shipping Fee Discrepancy'] as const).flatMap(label => {
      const sources = report.supportingChecks.filter(check => check.worksheet === label)
      return (sources.length ? sources : [{ amount: undefined, periodStart: undefined, periodEnd: undefined }]).map((check, index) => ({
        label: check.periodStart && check.periodEnd ? `${label} · ${check.periodStart} – ${check.periodEnd}`
          : sources.length > 1 ? `${label} · ${index + 1}` : label,
        source: check.amount, calculated: undefined, difference: undefined, mismatch: false,
        note: 'Pembanding terhadap dana cair menunggu verifikasi struktur dan cakupan worksheet.',
      }))
    }),
  ]
  return { name: 'Rekonsiliasi sumber', headers: ['Pembanding', 'Sumber (Rp)', 'Perhitungan (Rp)', 'Selisih (Rp)', 'Status', 'Catatan'],
    notes: [...report.warnings, ...report.unmatched],
    rows: [...checks, ...report.skuComparison, ...remaining].map(row => [
      row.label, row.source, row.calculated, row.difference,
      row.difference === undefined ? 'Belum tersedia' : row.difference || row.mismatch ? 'Belum cocok' : 'Cocok', row.note,
    ]) }
}

export function operatingExpensesTable(report: Report, storeName: string): BusinessReportTable {
  return { name: 'Biaya Operasional', headers: ['Tanggal', 'Nama', 'Toko penerima', 'Kategori', 'Klasifikasi', 'Jenis biaya', 'Pembayaran', 'Catatan', 'Sumber', 'Nominal atau alokasi (Rp)', 'Masuk beban operasional'],
    rows: report.expenseEntries.map(row => [
      row.date, row.name, storeName, row.category ?? 'Biaya lainnya', row.tax ? 'Pajak usaha' : expenseClasses[row.classification ?? 'operating'],
      row.type === 'fixed' ? 'Tetap' : row.type === 'variable' ? 'Variabel' : undefined, row.status === 'paid' ? 'Lunas' : row.status === 'unpaid' ? 'Belum dibayar' : undefined,
      row.note, row.sharedWith ? 'Bagian biaya bersama' : 'Biaya toko', row.amount, (row.classification ?? 'operating') === 'operating' ? 'Ya' : 'Tidak',
    ]) }
}

export type Comparison = { current: { period: Period; report: Report }; baseline: { period: Period; report: Report }; basis: string }
export function comparisonTable({ current, baseline, basis }: Comparison): BusinessReportTable {
  const span = (period: Period) => `${period.from} – ${period.to}`
  return { name: 'Perbandingan Periode',
    headers: ['Metrik', 'Satuan', 'Periode utama', 'Periode pembanding', 'Selisih', 'Perubahan (%)'],
    notes: [
      `Basis ${basis}. Utama ${span(current.period)} · ${resultLabel(current.report.netStatus)}. Pembanding ${span(baseline.period)} · ${resultLabel(baseline.report.netStatus)}.`,
      'Selisih margin dinyatakan dalam poin persentase. Perubahan relatif hanya dihitung ketika pembanding positif. ROAS lintas periode tetap berstatus estimasi.',
      ...[current, baseline].filter(entry => entry.report.roasStatus === 'estimated').map(entry => `ROAS ${span(entry.period)} memakai cakupan iklan atau penjualan yang belum sepenuhnya sebanding.`),
    ],
    rows: periodPerformance(current.report, baseline.report).map(row => {
      const scale = (value?: number) => value === undefined ? undefined : value * (row.type === 'percent' ? 100 : 1)
      return [row.label, { rupiah: 'Rp', unit: 'Unit', percent: '% / pp', ratio: '×' }[row.type],
        scale(row.current), scale(row.previous), scale(row.difference), row.relative === undefined ? undefined : row.relative * 100]
    }) }
}

export function consolidatedTable(result: ReturnType<typeof consolidatedAnalysis>): BusinessReportTable {
  return {
    name: 'Analisis Multi Toko', headers: ['Toko', 'Omzet kotor (Rp)', 'Pesanan', 'Unit bersih', 'Unit estimasi', 'Iklan (Rp)', 'HPP (Rp)',
      'Operasional (Rp)', 'Bagian seluruh biaya bersama (Rp)', 'Laba operasional (Rp)', 'Laba bersih (Rp)', 'Margin bersih atas penjualan bersih (%)', 'ROAS omzet kotor (×)', 'Status'],
    notes: [
      'Total menggabungkan angka yang tercatat dari masing-masing toko. Seluruh biaya bersama tercakup melalui bagian tiap toko. Bagian yang tidak memiliki toko aktif ditampilkan terpisah.',
      `Biaya bersama belum teralokasi ke toko aktif Rp ${result.unallocatedShared.toLocaleString('id-ID')}.`,
      'Margin gabungan memakai laba bersih dibagi penjualan bersih. ROAS gabungan memakai omzet kotor dibagi biaya iklan dan dikosongkan bila cakupan toko belum sebanding.',
    ],
    rows: [
      ...result.entries.map(({ name, report, allocated }) => [
        name, report.netStatus !== 'unavailable' ? report.profitLoss.grossSales : undefined, report.orders, report.units, report.estimatedUnits,
        report.profitLoss.ads, report.profitLoss.hpp, report.profitLoss.operatingExpense, allocated,
        report.profitLoss.operatingProfit, report.profitLoss.net, report.profitLoss.net === undefined || report.profitLoss.netSales <= 0 ? undefined : report.profitLoss.net / report.profitLoss.netSales * 100,
        report.roasStatus === 'complete' && report.ads > 0 ? report.profitLoss.grossSales / report.ads : undefined, resultLabel(report.netStatus),
      ]),
      ['Semua toko', result.grossSales, result.orders, result.units, result.estimatedUnits, result.ads, result.hpp, result.expense,
        result.shared, result.operatingProfit, result.net, result.margin === undefined ? undefined : result.margin * 100, result.blendedRoas,
        result.complete ? 'Tercatat' : 'Estimasi · data yang tersedia'],
    ],
  }
}
export function qualityTable(report: Report): BusinessReportTable {
  return { name: 'Kualitas Data', headers: ['Temuan', 'Rincian', 'Rekomendasi'],
    rows: dataQuality(report).map(row => [row.title, row.detail, row.action]), notes: report.warnings }
}
