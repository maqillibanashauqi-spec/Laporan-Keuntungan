import { describe, expect, it } from 'vitest'
import { analyze } from './engine'
import { nextRecurringExpense, sharedExpensesFor } from './expenses'
import { newStore, type Ad, type Expense, type Order } from './model'
import { deleteReport, importReport, restoreAdReport, restoreLegacyAds } from './reports'
import { matchOrderLines, type ShopeeRow } from './shopeeFinance'
import { restore } from './transfer'

const date = '2026-05-05'
const metadata = (filename: string, rows: number) => ({ filename, rows })
const order = (lineId: string, amount: number): Order => ({ lineId, order: 'SYN-1', date, sku: 'SKU-A', quantity: 1, revenue: amount })

describe('arsip dan rekonsiliasi impor', () => {
  it('mencatat baru, terkoreksi dan duplikat, lalu pulih dari backup setelah menghapus hanya satu berkas', () => {
    const initial = { ...newStore('Toko sintetis'), orders: [order('lama', 100)] }
    const first = importReport(initial, 'orders', [order('a', 200), order('b', 300)], metadata('mingguan.xlsx', 2))
    expect(first.counts.added).toBe(2)
    const second = importReport(first.store, 'orders', [order('a', 250), order('b', 300), order('c', 400)], metadata('bulanan.xlsx', 3))
    expect(second.counts).toMatchObject({ added: 1, duplicates: 1, updated: 1 })
    expect(second.store.orders.map(row => row.revenue)).toEqual([100, 250, 300, 400])
    const same = importReport(second.store, 'orders', [...second.store.importArchive!.batches[1].rows].reverse(), metadata('nama-lain.xlsx', 3))
    expect(same.counts.duplicates).toBe(3)
    expect(same.store).toBe(second.store)
    const restored = restore(JSON.parse(JSON.stringify({ version: 1, state: { stores: [second.store], active: initial.id } }))).stores[0]
    const deleted = deleteReport(restored, 'orders', restored.importArchive!.batches[1].info.id)
    expect(deleted.orders.map(row => row.revenue)).toEqual([100, 200, 300])
  })

  it('mempertahankan jumlah baris SKU identik, menahan koreksi ambigu dan dapat mengganti satu berkas', () => {
    const row: Order = { order: 'SYN-2', date, sku: 'SKU-A', revenue: 500, quantity: 1 }
    const first = importReport(newStore('Toko sintetis'), 'orders', [row, row], metadata('detail.xlsx', 2))
    expect(analyze(first.store).units).toBe(2)
    const next = importReport(first.store, 'orders', [{ ...row, quantity: 2 }], metadata('koreksi.xlsx', 1))
    expect(next.blocked).toBe('identity')
    expect(next.store).toBe(first.store)
    const replaced = importReport(first.store, 'orders', [{ ...row, quantity: 2, revenue: 1000 }], metadata('pengganti.xlsx', 1), undefined,
      { id: first.store.importArchive!.batches[0].info.id })
    expect(replaced.store.orders).toHaveLength(1)
    expect(analyze(replaced.store)).toMatchObject({ units: 2, revenue: 1000 })
  })

  it('memerlukan pilihan untuk iklan tumpang tindih dan dapat memulihkan sumber yang dikecualikan', () => {
    const row: Ad = { date, periodEnd: '2026-05-08', spend: 500 }
    const first = importReport(newStore('Toko sintetis'), 'ads', [row], metadata('pekan-1.csv', 1))
    const incoming: Ad = { date: '2026-05-07', periodEnd: '2026-05-12', spend: 900 }
    expect(importReport(first.store, 'ads', [incoming], metadata('pekan-2.csv', 1)).blocked).toBe('ads')
    const selected = importReport(first.store, 'ads', [incoming], metadata('pekan-2.csv', 1), undefined, { preferIncomingAds: true }).store
    expect(analyze(selected).ads).toBe(900)
    expect(selected.importArchive!.batches[0].excluded).toBe(true)
    expect(analyze(restoreAdReport(selected, first.store.importArchive!.batches[0].info.id)).ads).toBe(500)
    const legacy = importReport({ ...newStore('Lama'), ads: [row] }, 'ads', [incoming], metadata('pekan-2.csv', 1), undefined, { preferIncomingAds: true }).store
    expect(analyze(restoreLegacyAds(legacy)).ads).toBe(500)
  })
})

describe('laporan laba rugi dan biaya', () => {
  it('membedakan unit pesanan, retur, penjualan, dan beban HPP serta memilih variasi yang tepat', () => {
    const red = { ...order('red', 1000), productId: 'P', variationId: 'red', quantity: 4, returned: 2, restocked: 1 }
    const blue = { ...order('blue', 1000), productId: 'P', variationId: 'blue', quantity: 2, returned: 0 }
    const sku = (variationId: string): ShopeeRow => ({
      order: red.order, date, fees: 0, shopee: { level: 'Sku', orderDate: date, gross: 500, payout: 400, components: {}, productId: 'P', variationId },
    })
    expect(matchOrderLines([sku('blue'), sku('red')], [red, blue])).toEqual([[blue], [red]])
    const store = { ...newStore('Toko sintetis'), orders: [red, blue], costs: [{ productId: 'P', cost: 100 }],
      income: [{ order: red.order, date, fees: 200, refund: 100 }], ads: [{ date, spend: 40 }] }
    expect(analyze(store)).toMatchObject({ orderedUnits: 6, returnedUnits: 2, units: 4, hppUnits: 5, hpp: 500 })
    expect(analyze({ ...store, orders: [{ ...red, returned: 4, restocked: 0 }] }).profitLoss.hpp).toBe(400)
    const later = '2026-06-10'
    const booked = analyze({ ...store, income: [
      { ...sku('red'), date: later }, { ...sku('blue'), date: later },
      { order: red.order, date: later, fees: 0, shopee: { level: 'Order', orderDate: date, gross: 1000, payout: 800, components: {} } },
    ] }, { basis: 'settlement', from: later, to: later })
    expect(booked).toMatchObject({ orderedUnits: 6, returnedUnits: 2, units: 4, hppUnits: 5 })
    const payouts: ShopeeRow[] = [
      { ...sku('red') },
      { ...sku('red'), date: later },
      { ...sku('blue'), date: later },
      { order: red.order, date, fees: 0, shopee: { level: 'Order', orderDate: date, gross: 500, payout: 400, components: {} } },
      { order: red.order, date: later, fees: 0, shopee: { level: 'Order', orderDate: date, gross: 500, payout: 400, components: {} } },
    ]
    expect(analyze({ ...store, income: payouts }, { basis: 'settlement', from: later }).hppUnits).toBe(2)
    expect(analyze({ ...store, income: payouts }).hppUnits).toBe(5)
  })

  it('membagi biaya bersama, mengecualikan HPP, persediaan dan aset, serta mengurangi biaya non-operasional dan pajak sekali', () => {
    const base = newStore('Toko sintetis')
    const other = newStore('Toko lain')
    const expense = (id: string, amount: number, classification: Expense['classification'], tax = false): Expense =>
      ({ id, name: id, date, amount, classification, tax })
    const store = { ...base, orders: [order('a', 1000)], income: [{ order: 'SYN-1', date, fees: 120, refund: 50 }],
      ads: [{ date, spend: 40 }], costs: [{ sku: 'SKU-A', cost: 300 }],
      expenses: [expense('operasional', 100, 'operating'), expense('hpp', 400, 'hpp'), expense('stok', 400, 'inventory'),
        expense('aset', 900, 'asset'), expense('lain', 30, 'nonOperating'), expense('pajak', 10, 'nonOperating', true)],
    }
    const shared = [{ ...expense('sewa', 21, 'operating'), sharedWith: [base.id, other.id] }]
    const state = restore(JSON.parse(JSON.stringify({ version: 1, state: { stores: [store, other], active: store.id, sharedExpenses: shared } })))
    expect(sharedExpensesFor(state.sharedExpenses!, other.id)[0].amount).toBe(10)
    const report = analyze(state.stores[0], {}, sharedExpensesFor(state.sharedExpenses!, base.id))
    expect(report).toMatchObject({ expense: 111, net: 339, profitLoss: { grossSales: 1000, netSales: 950, hpp: 300,
      grossProfit: 650, marketplace: 120, beforeAds: 530, operatingProfit: 379, nonOperating: 30, tax: 10, net: 339 } })
  })

  it('memindahkan diskon seller yang dikenal ke penjualan bersih tanpa mengurangi laba dua kali', () => {
    const orderRow: ShopeeRow = { order: 'SYN-1', date, fees: 0, refund: -100, autoAds: -50,
      shopee: { level: 'Order', orderDate: date, gross: 1000, payout: 700, components: { 'Voucher Ditanggung Seller': -70 } } }
    const store = { ...newStore('Toko sintetis'), orders: [order('a', 1000)], income: [orderRow],
      ads: [{ date, spend: 90 }], costs: [{ sku: 'SKU-A', cost: 300 }],
      expenses: [{ id: 'e', date, name: 'Operasional', amount: 20 }],
    }
    const report = analyze(store)
    expect(report.profitLoss).toMatchObject({ sellerDiscount: 70, netSales: 830, marketplace: 80, ads: 90, operatingProfit: 340, net: 340 })
    expect(report.netStatus).toBe('estimated')
  })

  it('membatasi biaya bulanan menjadi satu catatan per sumber dan menyesuaikan hari akhir bulan', () => {
    const source: Expense = { id: 's', name: 'Sewa', date: '2026-01-31', amount: 100, recurring: true, status: 'paid' }
    const entry = nextRecurringExpense(source, '2026-02', [])
    expect(entry).toMatchObject({ date: '2026-02-28', recurrenceId: 's', recurrenceMonth: '2026-02', recurring: false })
    expect(entry?.status).toBeUndefined()
    expect(nextRecurringExpense(source, '2026-02', [entry!])).toBeUndefined()
  })
})
