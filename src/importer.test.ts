import { expect, it } from 'vitest'
import { detect, mapColumns, parseReport, rupiah } from './importer'
import { restore } from './transfer'
it('mendeteksi worksheet dan header serta mengabaikan kolom pribadi', () => {
  const sheets = [
    { name: 'Info', rows: [['Sampul']] },
    { name: 'Data', rows: [['Laporan sintetis'], ['Order ID', 'Tanggal Pesanan', 'Line Revenue', 'SKU', 'Telepon'], ['0001', '04/05/2026', '12.500,00', 'SKU-1', '0123']] },
  ]
  const found = detect(sheets)
  expect(found).toMatchObject({ kind: 'orders', sheet: 1, header: 1 })
  const sheet = sheets[1]
  const result = parseReport('orders', sheet, 1, mapColumns('orders', sheet.rows[1]), 'id', 1)
  expect(result.errors).toEqual([])
  expect(result.rows[0]).toMatchObject({ order: '0001', date: '2026-05-04', revenue: 12500, sku: 'SKU-1' })
  expect(JSON.stringify(result.rows)).not.toContain('0123')
})
it('menolak mapping tidak lengkap, tanggal invalid dan angka ambigu untuk format yang dipilih', () => {
  const sheet = { name: 'Other', rows: [['A', 'B', 'C'], ['O', '2026-02-30', '1']] }
  expect(parseReport('orders', sheet, 0, {}, 'id', 1).errors[0]).toMatch(/Format belum dikenali/)
  expect(parseReport('orders', sheet, 0, { order: 0, date: 1, revenue: 2 }, 'id', 1).errors).toEqual(expect.arrayContaining([expect.stringMatching(/tanggal/)]))
  expect(() => rupiah('1,234.56', 'id')).toThrow()
  expect(rupiah('1,234.56', 'intl')).toBe(1234.56)
})
it('memvalidasi backup dan mempertahankan hanya kolom yang diizinkan', () => {
  const store = { id: 'id', name: 'Toko sintetis', orders: [{ order: 'O', date: '2026-05-04', revenue: 100, telephone: '0123' }], income: [], ads: [], expenses: [], costs: [] }
  expect(JSON.stringify(restore({ version: 1, state: { stores: [store], active: 'id' } }))).not.toContain('telephone')
  expect(() => restore({ version: 1, state: { stores: [{ ...store, costs: [{ sku: 'A', cost: -1 }] }], active: 'id' } })).toThrow()
})

it('membatasi deteksi CSV ke Iklan meskipun header Penghasilan juga cocok', async () => {
  const { readReport } = await import('./importer')
  const header = 'Order ID,Release Date,Marketplace Fees,Refund Amount,Settlement ID,Date,Ad Spend'
  const csv = await readReport(new File([`${header}\nORDER,2026-05-04,1200,0,ENTRY,2026-05-04,500`], 'iklan.csv'))
  expect(detect(csv)).toMatchObject({ kind: 'ads', score: 2 })
  expect(parseReport('income', csv[0], 0, mapColumns('income', csv[0].rows[0]), 'id', 1).errors[0]).toMatch(/Gunakan XLSX/)
  expect(parseReport('ads', csv[0], 0, mapColumns('ads', csv[0].rows[0]), 'id', 1).rows).toMatchObject([{ spend: 500 }])

  const unknown = await readReport(new File(['Order ID,Release Date,Marketplace Fees\nID,2026-05-04,500'], 'belum-dikenal.csv'))
  expect(detect(unknown)).toMatchObject({ kind: 'ads', score: 0 })
})

it('menolak identitas HPP yang berpotensi sebagai formula spreadsheet', async () => {
  const { importCosts } = await import('./transfer')
  const csv = 'productId,sku,variationId,name,variation,cost\n=1+1,SKU-X,,,Produk,100'
  await expect(importCosts(new File([csv], 'hpp.csv'))).rejects.toThrow(/formula/)
})

it('menolak file import yang melebihi batas ukuran', async () => {
  const { readReport, MAX_IMPORT_BYTES } = await import('./importer')
  await expect(readReport({ name: 'besar.csv', size: MAX_IMPORT_BYTES + 1 } as File)).rejects.toThrow(/melebihi batas/)
})

it('menandai laporan tanpa transaksi dan melarang penyimpanan preview parsial', async () => {
  const { canSaveReport } = await import('./importer')
  const header = ['Date', 'Ad Spend']
  const mapping = mapColumns('ads', header)
  const empty = parseReport('ads', { name: 'Iklan', rows: [header, ['', '']] }, 0, mapping, 'id', 1)
  expect(empty).toEqual({ rows: [], errors: [expect.stringMatching(/Tidak ada transaksi valid/)] })
  expect(canSaveReport(empty)).toBe(false)
  const valid = ['2026-05-04', 0]
  const invalid = ['2026-02-30', 100]
  const allInvalid = parseReport('ads', { name: 'Iklan', rows: [header, invalid] }, 0, mapping, 'id', 1)
  expect(allInvalid.errors).toHaveLength(2)
  expect(canSaveReport(allInvalid)).toBe(false)
  const partial = parseReport('ads', { name: 'Iklan', rows: [header, valid, invalid] }, 0, mapping, 'id', 1)
  expect(partial.rows).toHaveLength(1)
  expect(canSaveReport(partial)).toBe(false)
  expect(canSaveReport(parseReport('ads', { name: 'Iklan', rows: [header, valid] }, 0, mapping, 'id', 1))).toBe(true)
})
