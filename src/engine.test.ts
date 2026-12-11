import { describe, expect, it } from 'vitest'
import { allocate, analyze } from './engine'
import type { Store } from './model'

function sample(): Store {
  const date = '2026-05-04'
  return {
    id: 'synthetic', name: 'Toko sintetis',
    orders: [
      { order: 'A', lineId: '1', date, productId: 'P1', sku: 'RED', variationId: 'V1', quantity: 2, revenue: 20000 },
      { order: 'A', lineId: '2', date, productId: 'P1', sku: 'BLUE', variationId: 'V2', quantity: 1, revenue: 10000 },
    ],
    income: [{ order: 'A', entryId: '1', date, fees: 3000 }],
    ads: [{ date, sku: 'RED', spend: 1000, attributed: 5000 }],
    costs: [{ sku: 'RED', cost: 4000 }, { sku: 'BLUE', cost: 3500 }],
    expenses: [{ id: '1', date, amount: 500, name: 'Kemasan' }],
  }
}

describe('rekonsiliasi keuntungan', () => {
  it('membagi potongan untuk pesanan multi-produk dan memakai jumlah unit asli', () => {
    const result = analyze(sample())
    expect(result).toMatchObject({ orders: 1, units: 3, revenue: 30000, fees: 3000, hpp: 11500, ads: 1000, expense: 500, profit: 14500, net: 14000, roas: 30, adRoas: 5 })
    expect(result.products.find(p => p.sku === 'RED')).toMatchObject({ fees: 2000, hpp: 8000, directAds: 1000 })
    expect(result.products.find(p => p.sku === 'BLUE')).toMatchObject({ fees: 1000, hpp: 3500, directAds: 0 })
    expect(allocate(7, [1, 1, 1]).reduce((sum, n) => sum + n, 0)).toBe(7)
    expect(allocate(-7, [1, 1, 1]).reduce((sum, n) => sum + n, 0)).toBe(-7)
  })
  it('menerapkan refund dan unit retur, serta mengecualikan penjualan batal', () => {
    const store = sample()
    store.income[0].refund = 9000
    store.orders[0].returned = 1
    store.orders[0].restocked = 1
    store.orders.push({ ...store.orders[1], order: 'B', status: 'Dibatalkan' })
    const result = analyze(store)
    expect(result).toMatchObject({ revenue: 21000, units: 2, hpp: 7500, orders: 1 })
    expect(result.products.find(p => p.sku === 'RED')?.revenue).toBe(14000)
  })
  it('mendeteksi duplikat dengan ID serta fallback isi identik', () => {
    const store = sample()
    store.orders.push({ ...store.orders[0] })
    store.income.push({ ...store.income[0] })
    store.ads.push({ ...store.ads[0] })
    const result = analyze(store)
    expect(result).toMatchObject({ revenue: 30000, fees: 3000, ads: 1000 })
    expect(result.warnings.filter(w => w.includes('Duplikat'))).toHaveLength(3)
  })
  it('menandai HPP kosong dan unit kosong tanpa mengasumsikan satu unit', () => {
    const store = sample()
    store.costs = []
    delete store.orders[0].quantity
    const result = analyze(store)
    expect(result).toMatchObject({ units: 1, hpp: 0 })
    expect(result.warnings.join(' ')).toMatch(/Unit tidak tersedia.*belum memiliki HPP/)
  })
  it('mencatat saldo iklan otomatis hanya jika laporan iklan tidak ada', () => {
    const store = sample()
    store.income[0].autoAds = 1800
    expect(analyze(store)).toMatchObject({ ads: 1000, fees: 3000 })
    store.ads = []
    const result = analyze(store)
    expect(result).toMatchObject({ ads: 1800, fees: 3000 })
    expect(result.products[0]).toMatchObject({ estimatedAds: 1200, directAds: 0, adRoas: null })
  })
  it('membedakan tanggal pesanan, pencairan, dan biaya aktual pada periode berbeda', () => {
    const store = sample()
    store.income[0].date = '2026-05-06'
    const orderBasis = analyze(store, { from: '2026-05-04', to: '2026-05-04' })
    expect(orderBasis).toMatchObject({ revenue: 30000, fees: 3000, ads: 1000 })
    expect(orderBasis.warnings.join(' ')).toMatch(/Cakupan tanggal laporan berbeda.*di luar filter/)
    const settlementBasis = analyze(store, { from: '2026-05-06', to: '2026-05-06', basis: 'settlement' })
    expect(settlementBasis).toMatchObject({ revenue: 30000, fees: 3000, ads: 0 })
    store.income.push({ order: 'A', date: '2026-06-01', fees: -50, refund: 200 })
    expect(analyze(store, { from: '2026-06-01', basis: 'settlement' })).toMatchObject({ revenue: -200, fees: -50, units: 0, orders: 0 })
  })
  it('menampilkan penghasilan tanpa pesanan dan pesanan belum cair', () => {
    const store = sample()
    store.income[0].order = 'ORPHAN'
    const result = analyze(store)
    expect(result.unmatched).toEqual(['Pesanan tanpa pencairan A', 'Penghasilan tanpa pesanan ORPHAN'])
    expect(result).toMatchObject({ revenue: 30000, fees: 3000 })
  })
  it('mempertahankan total iklan tingkat toko dan memisahkan biaya langsung', () => {
    const store = sample()
    store.ads.push({ date: '2026-05-04', spend: 900, attributed: 2700 })
    const result = analyze(store)
    expect(result).toMatchObject({ ads: 1900, directAds: 1000, estimatedAds: 900, attributed: 7700 })
    expect(result.products.find(p => p.sku === 'RED')).toMatchObject({ ads: 1600, directAds: 1000, estimatedAds: 600, adRoas: 5 })
  })
})

describe('regresi laba dan biaya iklan', () => {
  it('mengurangi detail dari baris total dan mengabaikan saldo otomatis untuk tanggal yang sama', () => {
    const store = sample()
    const date = store.ads[0].date
    store.ads.push({ date, name: 'Total Iklan', spend: 1600, attributed: 7000, entryId: 'total' })
    store.ads.push({ date, name: 'Grand Total', spend: 1600, attributed: 7000, entryId: 'total-alternatif' })
    store.income[0].autoAds = 1600
    const result = analyze(store)
    expect(result).toMatchObject({ ads: 1600, directAds: 1000, estimatedAds: 600, attributed: 7000 })
    expect(result.daily.reduce((sum, day) => sum + day.ads, 0)).toBe(result.ads)
  })

  it('menandai total iklan yang tidak konsisten tanpa menambahkan detail dan total', () => {
    const store = sample()
    store.ads.push({ date: store.ads[0].date, name: 'Total', spend: 400 })
    const result = analyze(store)
    expect(result).toMatchObject({ ads: 1000, netStatus: 'estimated' })
    expect(result.warnings.join(' ')).toMatch(/melampaui baris total/)
  })

  it('menandai laba estimasi saat HPP, unit, pencairan, iklan atau biaya operasional belum lengkap', () => {
    expect(analyze(sample()).netStatus).toBe('complete')
    const cases: Array<(s: Store) => void> = [
      s => { s.costs = [] }, s => { delete s.orders[0].quantity }, s => { s.income = [] },
      s => { s.ads = [] }, s => { s.expenses = [] }, s => { s.ads[0].date = '2026-05-03' },
      s => { s.orders[0].returned = 1 },
    ]
    for (const modify of cases) {
      const store = sample()
      modify(store)
      expect(analyze(store).netStatus).toBe('estimated')
    }
    const store = sample()
    store.orders = []
    store.income = []
    expect(analyze(store).netStatus).toBe('unavailable')
  })

  it('memberi penanda estimasi yang sama pada kartu dan ringkasan ekspor', async () => {
    const { netDisplay, summary } = await import('./Dashboard')
    const store = sample()
    store.costs = []
    const report = analyze(store)
    expect(netDisplay(report).label).toBe('Laba bersih (estimasi)')
    expect(summary(report)).toContainEqual(['Laba bersih (estimasi)', netDisplay(report).value])
    expect(summary(report).some(([label]) => label === 'Laba bersih')).toBe(false)
    store.orders = []
    store.income = []
    expect(netDisplay(analyze(store)).value).toBe('—')
  })
})

it('menampilkan status ROAS aktual hanya jika cakupan penjualan dan iklan cocok', async () => {
  const { summary } = await import('./Dashboard')
  const store = sample()
  const matching = analyze(store)
  expect(matching.roasStatus).toBe('complete')
  expect(summary(matching)).toContainEqual(['ROAS toko', expect.stringContaining('AKTUAL')])
  store.ads[0].periodEnd = '2026-05-31'
  const different = analyze(store)
  expect(different.roasStatus).toBe('estimated')
  expect(summary(different)).toContainEqual(['ROAS toko', expect.stringContaining('ESTIMASI')])
  expect(summary(different)).toContainEqual(['Status laba bersih', 'ESTIMASI'])
  expect(summary(analyze({ ...store, orders: [], income: [], ads: [] }))).toContainEqual(['ROAS toko', '— · DATA BELUM LENGKAP'])
})

it('berbagi identitas HPP antara baris analisis dan katalog serta menolak laba final bila HPP belum diisi', async () => {
  const { setCosts } = await import('./costs')
  const store = sample()
  store.costs = [{ productId: 'P1', cost: 3000 }, { productId: 'P1', variationId: 'V1', cost: 4500 }]
  const first = analyze(store)
  const red = first.products.find(p => p.sku === 'RED')!
  const blue = first.products.find(p => p.sku === 'BLUE')!
  expect(red).toMatchObject({ cost: 4500, hpp: 9000, profit: 8000, actualUnits: 2, estimatedUnits: 0 })
  expect(blue).toMatchObject({ cost: 3000, hpp: 3000 })
  expect(first.costCatalog.find(row => row.key === red.key)?.resolved?.cost).toBe(red.cost)
  expect(first.costCatalog.find(row => row.key === blue.key)?.resolved?.cost).toBe(blue.cost)
  const changed = analyze({ ...store, costs: setCosts(store.costs, [{ product: red, cost: 6000 }]) })
  expect(changed.products.find(p => p.key === red.key)).toMatchObject({ cost: 6000, hpp: 12000, profit: 5000 })
  expect(changed.hpp).toBe(15000)
  const incomplete = analyze({ ...store, costs: [] }).products.find(p => p.key === red.key)!
  expect(incomplete.cost).toBeUndefined()
  expect(incomplete).toMatchObject({ dataIncomplete: true, breakEven: null, attributedProfit: null })
})

it('menggunakan margin kontribusi untuk break-even, target dan estimasi laba teratribusi', () => {
  const store = sample()
  store.targetProfitPerUnit = 1000
  const product = analyze(store).products.find(p => p.sku === 'RED')!
  expect(product).toMatchObject({
    contribution: 9667, breakEven: 20000 / 9667, maxAdSpend: 7667, maxAdPerUnit: 3833.5, targetRoas: 20000 / 7667,
    targetDelta: 3333.5, adEvaluation: 'Di atas break-even ROAS',
  })
  expect(product.attributedProfit).toBeCloseTo(1416.75)
  expect(analyze(store).profitability).toMatchObject({
    contribution: 15000, afterAds: 14000, targetTotal: 3000, maxAdSpend: 12000,
    targetRoas: 2.5, breakEven: 2, targetDeltaTotal: 11000,
  })
  store.ads[0].periodEnd = '2026-05-31'
  expect(analyze(store).products.find(p => p.sku === 'RED')).toMatchObject({ attributedProfit: null, adEvaluation: 'Perlu evaluasi karena periode berbeda' })
  store.costs[0].cost = 20000
  expect(analyze(store).products.find(p => p.sku === 'RED')?.breakEven).toBeNull()
})


it('menandai ROAS lintas periode tetapi tetap menghitung target jika biaya tersedia, dan mengosongkan rasio saat anggaran nol', () => {
  const store = sample()
  store.reportImports = { income: [{ filename: 'Penghasilan sintetis', rows: 1, from: '2026-05-01', to: '2026-05-31' }] }
  store.targetProfitPerUnit = 1000
  expect(analyze(store)).toMatchObject({ roasStatus: 'estimated', comparablePeriods: false, profitability: { targetRoas: 2.5 } })
  store.reportImports = undefined
  store.targetProfitPerUnit = 10000
  expect(analyze(store).profitability).toMatchObject({ targetTotal: 30000, maxAdSpend: 0, targetRoas: null, targetFeasible: false })
})

it('memindahkan biaya dan metrik iklan ke hasil pemetaan tanpa mengubah total, termasuk setelah restore', async () => {
  const { restore } = await import('./transfer')
  const store = sample()
  store.ads.push({
    date: store.ads[0].date, productId: 'IKLAN-ALIAS', spend: 69495, attributed: 90000, directGmv: 40000,
    adMetrics: { views: 1000, clicks: 100, conversions: 25, sold: 30 },
  })
  const previous = analyze(store)
  expect(previous.reconciliation.unallocatedAds).toBe(69495)
  const key = previous.adMappings[0].key
  const product = previous.products.find(p => p.sku === 'BLUE')!
  store.adMappings = { [key]: product.key }
  const restored = restore(JSON.parse(JSON.stringify({ version: 1, state: { stores: [store], active: store.id } }))).stores[0]
  const report = analyze(restored)
  expect(report.ads).toBe(previous.ads)
  expect(report.profit).toBe(previous.profit)
  expect(report.reconciliation.unallocatedAds).toBe(0)
  expect(report.reconciliation.difference).toBe(0)
  expect(report.reportedAdRoas).toBe(95000 / 70495)
  expect(report.reportedDirectRoas).toBeNull()
  expect(report.products.find(p => p.key === product.key)?.performance).toMatchObject({
    views: 1000, clicks: 100, conversions: 25, sold: 30, ctr: 0.1, cpc: 694.95,
    conversionRate: 0.25, costPerConversion: 2779.8, directRoas: 40000 / 69495,
  })
})

it('mensyaratkan margin, ruang anggaran dan konversi sebelum menyarankan menaikkan iklan', () => {
  const store = sample()
  store.targetProfitPerUnit = 1000
  const recommendation = () => analyze(store).products.find(p => p.sku === 'RED')?.recommendation
  expect(recommendation()).toBe('DATA BELUM MENCUKUPI')
  store.ads[0].adMetrics = { conversions: 10 }
  expect(recommendation()).toBe('PERTAHANKAN IKLAN')
  store.ads[0].adMetrics.conversions = 20
  expect(recommendation()).toBe('PERTIMBANGKAN NAIKKAN IKLAN')
  store.targetProfitPerUnit = 4700
  expect(recommendation()).toBe('EVALUASI DAN KURANGI IKLAN')
  store.costs[0].cost = 20000
  expect(recommendation()).toBe('PERTIMBANGKAN HENTIKAN IKLAN')
})
