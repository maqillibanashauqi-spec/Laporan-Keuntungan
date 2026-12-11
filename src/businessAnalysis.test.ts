import { expect, it } from 'vitest'
import { comparisonPeriods, consolidatedAnalysis, dataQuality, expenseComposition, periodPerformance, salesTrend } from './businessAnalysis'
import { consolidatedTable, operatingExpensesTable, profitLossTable, reconciliationTable } from './businessTables'
import { analyze } from './engine'
import { newStore, type Expense } from './model'

const date = '2026-05-01'
function fixture(name: string, revenue: number, spend: number) {
  const store = newStore(name)
  return { ...store,
    orders: [{ order: 'SYN-1', date, productId: 'P', quantity: 1, returned: 0, revenue }],
    income: [{ order: 'SYN-1', date, fees: 10, refund: 5 }],
    ads: [{ date, productId: 'P', spend }],
    costs: [{ productId: 'P', cost: 15 }],
    expenses: [{ id: 'expense', date, name: 'Operasional', amount: 10 }],
  }
}

it('memakai periode sebelumnya dengan durasi sama dan tidak mengisi pembanding kosong sebagai nol', () => {
  const store = fixture('Sintetis', 100, 10)
  const report = analyze(store)
  const periods = comparisonPeriods(report, { from: '2026-05-01', to: '2026-05-02' }, { from: '', to: '' })
  expect(periods?.baseline).toEqual({ from: '2026-04-29', to: '2026-04-30' })
  const empty = analyze(store, periods!.baseline)
  expect(periodPerformance(report, empty).find(row => row.label === 'Omzet kotor')).toMatchObject({
    current: 100, previous: undefined, difference: undefined, relative: undefined,
  })
  const comparison = periodPerformance(report, analyze(fixture('Pembanding', 80, 10)))
  expect(comparison.find(row => row.label === 'Omzet kotor')).toMatchObject({ current: 100, previous: 80, difference: 20, relative: 0.25 })
  expect(comparison.find(row => row.label === 'Margin penjualan')?.relative).toBeUndefined()
})

it('menggabungkan toko dengan nomor pesanan sama, membagi biaya sekali, dan menimbang rasio berdasarkan denominator', () => {
  const first = fixture('Toko A', 100, 10)
  const second = fixture('Toko B', 300, 50)
  const shared: Expense = { id: 'shared', date, name: 'Sewa', amount: 21, sharedWith: [first.id, second.id] }
  const result = consolidatedAnalysis([first, second], [shared, shared], { from: date, to: date })
  expect(result).toMatchObject({ orders: 2, grossSales: 400, ads: 60, shared: 21, unallocatedShared: 0, expense: 41, complete: true })
  expect(result.entries.map(row => row.allocated)).toEqual([11, 10])
  expect(result.blendedRoas).toBeCloseTo(400 / 60)
  expect(result.net).toBe(result.entries.reduce((sum, row) => sum + row.report.net, 0))
  expect(result.margin).toBeCloseTo(result.net / 390)
  expect(consolidatedTable(result).rows.at(-1)?.[0]).toBe('Semua toko')
  expect(consolidatedAnalysis([first], [shared], {}).unallocatedShared).toBe(10)
  expect(consolidatedAnalysis([first, second], [shared], { from: '2026-06-01' }).blendedRoas).toBeUndefined()
})

it('menampilkan margin bulanan tertimbang dan tidak mengarang rincian iklan agregat', () => {
  const store = fixture('Sintetis', 100, 10)
  const aggregate = { ...store, ads: [{ date, productId: 'P', periodEnd: '2026-05-31', spend: 10 }] }
  expect(salesTrend(analyze(aggregate), 'daily')[0]).toMatchObject({ revenue: 95, ads: null, profit: null, margin: null })
  const month = salesTrend(analyze(aggregate), 'monthly')[0]
  expect(month).toMatchObject({ ads: 10, profit: 60 })
  expect(month.margin).toBeCloseTo(60 / 95)
  const across = { ...store, ads: [{ date, productId: 'P', periodEnd: '2026-06-15', spend: 10 }] }
  expect(salesTrend(analyze(across), 'monthly')[0]).toMatchObject({ ads: null, margin: null })
  expect(salesTrend(analyze({ ...store, ads: [] }), 'daily')[0].ads).toBeNull()
})

it('mempertahankan biaya HPP di ekspor pencatatan tanpa memasukkannya ke laba rugi atau komposisi beban', () => {
  const store = fixture('Sintetis', 100, 10)
  const costs: Expense[] = [
    { id: 'one', date, name: 'Packing', amount: 40, category: 'Packing', classification: 'hpp' },
    { id: 'two', date, name: 'Sewa', amount: 10, category: 'Sewa tempat', classification: 'operating' },
  ]
  const report = analyze({ ...store, expenses: costs })
  expect(report.profitLoss.operatingExpense).toBe(10)
  expect(expenseComposition(report.expenseEntries)).toEqual([{ name: 'Sewa tempat', value: 10 }])
  expect(operatingExpensesTable(report, store.name).rows[0]).toContain('Tidak')
  expect(profitLossTable(report).rows.find(row => row[0] === 'Biaya operasional tambahan')?.[1]).toBe(10)
  expect(reconciliationTable(report).rows.find(row => row[0] === 'Seller Fee')?.[4]).toBe('Belum tersedia')
})

it('memberi rekomendasi dengan tujuan yang sesuai untuk HPP, iklan, dan biaya operasional kosong', () => {
  const store = fixture('Sintetis', 100, 10)
  const findings = dataQuality(analyze({ ...store, costs: [], ads: [], expenses: [] }))
  expect(findings.map(row => row.tab)).toEqual(expect.arrayContaining(['costs', 'import', 'expenses']))
  expect(findings.every(row => row.action.length > 0)).toBe(true)
})
