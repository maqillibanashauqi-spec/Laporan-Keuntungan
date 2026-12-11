import { describe, expect, it } from 'vitest'
import { adBalanceReconciliation, adVatTotals, analyze } from './engine'
import { profitPlanning } from './adMetrics'
import { restore } from './transfer'
import { parseReport, readReport } from './importer'
import { newStore, type AdBalance } from './model'

const rows: AdBalance[] = [
  { date: '2026-11-01', kind: 'topup_manual', amount: 534170, balanceBefore: 1000, balanceAfter: 535170 },
  { date: '2026-11-02', kind: 'free_roas', amount: 519147, balanceBefore: 535170, balanceAfter: 1054317 },
  { date: '2026-11-30', kind: 'ad_spend', amount: -7835754 },
]

describe('Tahap 6 - akurasi finansial saldo dan PPN', () => {
  it('merekonsiliasi top-up, pemakaian, dan saldo tanpa menganggap top-up sebagai penggunaan', () => {
    expect(adBalanceReconciliation(rows)).toMatchObject({
      manualTopUp: 534170, incomeTopUp: 0, freeCredit: 519147,
      spend: 7835754, additions: 1053317,
    })
  })

  it('menghitung PPN tambahan sekali atau memakai PPN aktual', () => {
    expect(adVatTotals(7835754, { rate: 11, costIncludesVat: false })).toMatchObject({
      beforeVat: 7835754, vat: 861933, total: 8697687, estimated: true,
    })
    expect(adVatTotals(7835754, { rate: 11, costIncludesVat: false, actualVat: 800000 }))
      .toMatchObject({ beforeVat: 7835754, vat: 800000, total: 8635754, vatKnown: true, estimated: false })
  })

  it('mengikuti benchmark November dan tidak membebankan top-up sebagai iklan', () => {
    const skuRows = Array.from({ length: 722 }, (_, i) => ({
      order: 'B-1', date: '2026-11-30', fees: 0,
      shopee: { level: 'Sku' as const, orderDate: '2026-11-30', gross: 0, payout: 0, components: {},
        productId: `P-${i}`, sku: `SKU-${i}`, name: `Produk ${i}` },
    }))
    const store = {
      ...newStore('Benchmark Nov'),
      income: [{ order: 'B-1', date: '2026-11-30', fees: 0, refund: -532957,
        autoAds: -588038,
        shopee: { level: 'Order' as const, orderDate: '2026-11-30', gross: 53502961, payout: 41339244, components: {} } },
      ...skuRows],
      adBalances: [
        { date: '2026-11-01', kind: 'topup_income' as const, amount: 588038 },
        { date: '2026-11-01', kind: 'topup_manual' as const, amount: 534170 },
        { date: '2026-11-01', kind: 'free_roas' as const, amount: 519147 },
        { date: '2026-11-30', kind: 'ad_spend' as const, amount: -7835754 },
      ],
      costs: Array.from({ length: 722 }, (_, i) => ({ sku: `SKU-${i}`, cost: 37000 })),
      adTax: { rate: 11, costIncludesVat: false },
      shopee: { estimateUnits: true },
    }
    const report = analyze(store)
    expect(report.adBalance).toMatchObject({
      incomeTopUp: 588038, manualTopUp: 534170, freeCredit: 519147, spend: 7835754,
    })
    expect(report.adTax).toMatchObject({ paidBeforeVat: 7835754, vat: 861933, effectiveCost: 8697687 })
    expect(report.units).toBe(722)
    expect(report.hpp).toBe(26714000)
    expect(report.profit).toBe(6515595)
  })

  it('mendeteksi kolom debit/kredit saldo dari CSV sintetik', async () => {
    const csv = new File([
      'Tanggal Transaksi,Jenis Transaksi,Debit,Kredit,Saldo Akhir,Deskripsi,ID Transaksi\n' +
      '2026-11-01,Top up manual,,534170,534170,Isi saldo manual,BAL-1\n' +
      '2026-11-02,Pemakaian iklan,7835754,,,Klik iklan,BAL-2\n',
    ], 'Riwayat_saldo.csv')
    const sheets = await readReport(csv)
    const mapping = { date: 0, kind: 1, debit: 2, credit: 3, balanceAfter: 4, description: 5, entryId: 6 }
    const parsed = parseReport('balance', sheets[0], 0, mapping, 'id', 1)
    expect(parsed.errors).toEqual([])
    expect(parsed.rows).toEqual([
      expect.objectContaining({ kind: 'topup_manual', amount: 534170 }),
      expect.objectContaining({ kind: 'ad_spend', amount: -7835754 }),
    ])
  })

  it('tidak memakai top-up sebagai biaya iklan pada periode atau setelah PPN diubah', () => {
    const base = {
      ...newStore('Skenario periode'),
      income: [{ order: 'P-1', date: '2026-11-30', fees: 0, refund: 0, autoAds: -588038,
        shopee: { level: 'Order' as const, orderDate: '2026-11-30', gross: 53502961, payout: 41339244, components: {} } }],
      adBalances: [
        { date: '2026-11-30', kind: 'topup_income' as const, amount: 588038 },
        { date: '2026-11-30', kind: 'ad_spend' as const, amount: -7835754 },
      ],
      ads: [{ date: '2026-11-30', spend: 6632078, attributed: 54598171 }],
      costs: [{ sku: 'A', cost: 37000 }],
    }
    const estimated = analyze({ ...base, adTax: { rate: 11, costIncludesVat: false } }, { from: '2026-11-01', to: '2026-11-30' })
    const actual = analyze({ ...base, adTax: { rate: 11, costIncludesVat: false, actualVat: 800000 } }, { from: '2026-11-01', to: '2026-11-30' })
    expect(estimated.ads).toBe(8697687)
    expect(estimated.profit).toBe(41339244 + 588038 - estimated.hpp - 8697687)
    expect(actual.adTax).toMatchObject({ vat: 800000, vatKnown: true, estimated: false, effectiveCost: 8635754 })
    expect(actual.profit).toBe(estimated.profit + 61933)
  })

  it('memisahkan keuntungan setelah iklan dari biaya operasional dan laba bersih', () => {
    const planning = profitPlanning({
      revenue: 53502961, fees: 11575679, hpp: 26286000, units: 722,
      expense: 200000, ads: 8697687, salesKnown: true, unitsKnown: true,
      feesKnown: true, hppKnown: true, expenseKnown: true, adsKnown: true,
    })
    expect(planning.contribution).toBe(15641282)
    expect(planning.afterAds).toBe(6943595)
    expect(planning.netProfit).toBe(6743595)
  })

  it('memulihkan konfirmasi biaya operasional Rp0 dan menjaga pemisahan toko', () => {
    const store = newStore('Toko A')
    store.operatingExpenseConfirmedPeriods = [{ from: '2026-11-01', to: '2026-11-30' }]
    store.expenses = [{ id: 'other', date: '2026-11-01', name: 'Pengeluaran lain', amount: 50, classification: 'operating' }]
    const restored = restore(JSON.parse(JSON.stringify({
      version: 1,
      state: { stores: [store, newStore('Toko B')], active: store.id },
    })))
    expect(restored.stores).toHaveLength(2)
    expect(restored.stores[0].operatingExpenseConfirmedPeriods).toEqual([{ from: '2026-11-01', to: '2026-11-30' }])
    expect(restored.stores[0].expenses).toHaveLength(1)
    expect(restored.stores[1].expenses).toHaveLength(0)
  })

  it('mengukur kalkulasi sintetis pada 1.000, 10.000, dan 50.000 transaksi', () => {
    const sizes = [1000, 10_000, 50_000]
    for (const size of sizes) {
      const orders = Array.from({ length: size }, (_, i) => ({
        order: `PERF-${i}`, date: '2026-11-30', sku: `SKU-${i % 100}`,
        quantity: 1, revenue: 100000,
      }))
      const store = {
        ...newStore(`Perf ${size}`),
        orders,
        costs: Array.from({ length: 100 }, (_, i) => ({ sku: `SKU-${i}`, cost: 37000 })),
      }
      const start = performance.now()
      const report = analyze(store)
      const elapsed = performance.now() - start
      expect(report.orders).toBe(size)
      expect(report.units).toBe(size)
      expect(elapsed).toBeLessThan(10_000)
      console.log(`PERFORMANCE ${size}: ${elapsed.toFixed(1)}ms`)
    }
  })

  it('memperbarui HPP per unit untuk skenario celana dan kupluk', () => {
    const store = {
      ...newStore('HPP scenario'),
      orders: [
        { order: 'C-1', date: '2026-11-30', sku: 'CELANA', quantity: 1, revenue: 100000 },
        { order: 'K-1', date: '2026-11-30', sku: 'KUPLUK', quantity: 1, revenue: 100000 },
        { order: 'L-1', date: '2026-11-30', sku: 'LAIN', quantity: 1, revenue: 100000 },
      ],
      costs: [
        { sku: 'CELANA', cost: 15000 },
        { sku: 'KUPLUK', cost: 11000 },
        { sku: 'LAIN', cost: 37000 },
      ],
      income: [],
      ads: [],
    }
    const report = analyze(store)
    expect(report.hpp).toBe(63000)
    expect(report.products.find(row => row.sku === 'CELANA')?.cost).toBe(15000)
    expect(report.products.find(row => row.sku === 'KUPLUK')?.cost).toBe(11000)
    expect(report.products.find(row => row.sku === 'LAIN')?.cost).toBe(37000)
  })
})
