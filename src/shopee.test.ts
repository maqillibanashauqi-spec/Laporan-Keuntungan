import { expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { analyze } from './engine'
import { canSaveReport, readReport } from './importer'
import { newStore, type Ad, type AdBalance, type Income, type Order } from './model'
import { parseShopee } from './shopee'
import { restore } from './transfer'

const incomeFilename = 'Income.sudah dilepas.id.20261101_20261130.xlsx'
const ordersFilename = 'Order.toship.20261101_20261130.xlsx'
const adsFilename = 'Data+Keseluruhan+Iklan+Shopee-10_11_2026-10_12_2026.csv'
const split = (amount: number, count: number, i: number) => Math.floor(amount / count) + (i < amount % count ? 1 : 0)
const workbook = (sheets: [string, unknown[][]][]) => {
  const book = XLSX.utils.book_new()
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name)
  return book
}
const xlsxFile = (book: XLSX.WorkBook, filename: string, compressDimension = false) => {
  const raw = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  if (!compressDimension) return new File([raw], filename)
  const zip = XLSX.CFB.read(new Uint8Array(raw), { type: 'array' })
  const sheet = zip.FileIndex[zip.FullPaths.findIndex((file: string) => file.endsWith('/xl/worksheets/sheet5.xml'))]
  const xml = new TextDecoder().decode(Uint8Array.from(sheet.content as Uint8Array))
  expect(xml).toContain('BC1412')
  sheet.content = new TextEncoder().encode(xml.replace(/<dimension ref="[^"]+"\/>/, '<dimension ref="A1:A1"/>'))
  const bytes = Uint8Array.from(XLSX.CFB.write(zip, { type: 'array', fileType: 'zip' }) as number[])
  return new File([bytes], filename)
}
async function fixture(payoutOffset = 0) {
  const titles = Array<string>(55).fill('')
  const columns = {
    0: 'Lihat berdasarkan', 1: 'No. Pesanan', 2: 'No. Pengajuan', 3: 'ID Produk', 4: 'Nama Produk',
    5: 'Waktu Pesanan Dibuat', 6: 'Tanggal Dana Dilepaskan', 11: 'Harga Produk', 12: 'Jumlah Pengembalian Dana ke Pembeli',
    13: 'Biaya Isi Saldo Otomatis (dari Penghasilan)', 14: 'Biaya Admin', 15: 'Subsidi', 38: 'Total Penghasilan', 54: 'Pembeli internal',
  }
  Object.entries(columns).forEach(([i, name]) => { titles[Number(i)] = name })
  let skuIndex = 0
  const names = ['Kaos Padi', 'Kaos Taped', 'Kaos Bape', 'Kaos Pulau Batu']
  const incomeRows: unknown[][] = [['Pengelompokan 1'], ['Pengelompokan 2'], titles]
  for (let i = 0; i < 687; i++) {
    const row = Array<unknown>(55).fill('')
    const gross = split(53502961, 687, i)
    const payout = split(41339244 + payoutOffset, 687, i)
    const refund = -split(532957, 687, i)
    const auto = -split(588038, 687, i)
    const day = `2026-11-${String(1 + i % 30).padStart(2, '0')}`
    for (const [index, val] of [[0, 'Order'], [1, `SYN-${i}`], [5, day], [6, day], [11, gross], [12, refund], [13, auto], [14, -500], [15, 250], [38, payout], [54, 'SYNTHETIC-PRIVATE']] as [number, unknown][]) row[index] = val
    incomeRows.push(row)
    const count = i < 35 ? 2 : 1
    for (let j = 0; j < count; j++) {
      const sku = [...row]
      sku[0] = 'Sku'
      const productIndex = skuIndex < 238 ? 0 : skuIndex < 376 ? 1 : skuIndex < 480 ? 2 : skuIndex < 557 ? 3 : 4 + (skuIndex - 557) % 11
      skuIndex++
      sku[3] = String(1 + productIndex).padStart(4, '0')
      sku[4] = names[productIndex] ?? `Produk ${sku[3]}`
      sku[11] = split(gross, count, j)
      sku[12] = -split(Math.abs(refund), count, j)
      sku[13] = -split(Math.abs(auto), count, j)
      sku[38] = split(payout, count, j)
      incomeRows.push(sku)
    }
  }
  const adjustments = Array.from({ length: 12 }, () => [] as unknown[])
  adjustments.push(['Jenis Penyesuaian', 'Jumlah Penyesuaian', 'Tanggal Penyesuaian', 'ID Penyesuaian'])
  adjustments.push(['Kompensasi', 137751, '2026-11-29', 'SYN-ADJ'])
  const incomeBook = workbook([
    ['Summary', [['Harga Produk', 53502961], ['Total Penghasilan', 41339244 + payoutOffset]]],
    ['Adjustment', adjustments], ['Shipping Fee Discrepancy', [['Biaya', 50000]]], ['Seller Fee', [['Biaya', 40000]]], ['Penghasilan', incomeRows],
  ])
  const orderHeader = ['No. Pesanan', 'Status Pesanan', 'Status Pembatalan/ Pengembalian', 'Waktu Pesanan Dibuat', 'SKU Induk', 'Nama Produk', 'Nomor Referensi SKU', 'Nama Variasi', 'Harga Awal', 'Harga Setelah Diskon', 'Jumlah', 'Returned quantity', 'Subtotal Pesanan', 'Waktu Pesanan Selesai']
  const metadata = ['Semua Laporan Iklan CPC - Shopee Indonesia', 'Meta 2', 'Meta 3', 'Meta 4', 'Meta 5', 'Periode,10/11/2026 - 10/12/2026', '']
  const adHeader = 'Nama Iklan,Status,Jenis Iklan,Kode Produk,Dilihat,Jumlah Klik,Konversi,Konversi Langsung,Produk Terjual,Terjual Langsung,Omzet Penjualan,Penjualan Langsung (GMV Langsung),Biaya,Efektifitas Iklan,Efektivitas Langsung,Tanggal Mulai,Tanggal Selesai'
  const adRows = Array.from({ length: 15 }, (_, i) => [
    `Iklan ${i}`, 'Aktif', 'Produk', String(i + 1).padStart(4, '0'), 100, 3, '-', '-', 999, '-', split(54598171, 15, i).toFixed(2),
    split(51559274, 15, i).toFixed(2), (split(6632078, 15, i) + (i === 0 ? 0.25 : i === 1 ? -0.25 : 0)).toFixed(2), i % 2 ? 10 : 3, '-', '01/01/2000', '01/02/2000',
  ].join(','))
  const adsFile = new File(['\uFEFF' + [...metadata, adHeader, ...adRows].join('\n')], adsFilename)
  const [income, ads, orders] = await Promise.all([
    readReport(xlsxFile(incomeBook, incomeFilename, true)).then(rows => parseShopee(rows, incomeFilename)!),
    readReport(adsFile).then(rows => parseShopee(rows, adsFilename)!),
    readReport(xlsxFile(workbook([['orders', [orderHeader]]]), ordersFilename)).then(rows => parseShopee(rows, ordersFilename)!),
  ])
  const store = newStore('Sintetis')
  store.income = income.result.rows as Income[]
  store.ads = ads.result.rows as Ad[]
  store.shopee = income.options
  store.costs = Array.from({ length: 15 }, (_, i) => ({ productId: String(i + 1).padStart(4, '0'), cost: 37000 }))
  return { income, ads, orders, store, orderHeader }
}

it('memulihkan dimensi worksheet, membaca 687 Order dan 722 Sku tanpa duplikasi finansial', async () => {
  const { income, ads, orders, store } = await fixture()
  expect(income).toMatchObject({ sheet: 'Penghasilan', header: 2 })
  expect(income.result.errors).toEqual([])
  expect(income.result.rows).toHaveLength(1409)
  expect(store.income[0].shopee?.components).toMatchObject({ '15 · Biaya Admin': -500, '16 · Subsidi': 250 })
  expect(JSON.stringify(store.income)).not.toContain('SYNTHETIC-PRIVATE')
  expect(orders.result.errors).toEqual(['Laporan kosong.'])
  expect(canSaveReport(orders.result)).toBe(false)
  expect(ads).toMatchObject({ header: 7, period: { from: '2026-11-10', to: '2026-12-10' } })
  expect(ads.result.errors).toEqual([])
  expect(store.ads[0]).toMatchObject({ productId: '0001', spend: 442139.25, adMetrics: { sold: 999 } })
  expect(store.ads[0].adMetrics?.conversions).toBeUndefined()

  const withoutConsent = analyze(store)
  expect(withoutConsent).toMatchObject({ units: 0, hpp: 0, netStatus: 'estimated' })
  store.shopee = { ...store.shopee, estimateUnits: true }
  const report = analyze(store)
  expect(report).toMatchObject({
    orders: 687, units: 722, adCount: 15, revenue: 53502961, fees: 11575679, ads: 6632078, attributed: 54598171,
    adDirectGmv: 51559274, compensation: 137751, appliedAdjustment: 0, hpp: 26714000, netStatus: 'estimated',
    shopee: { orderRows: 687, skuRows: 722, gross: 53502961, refund: 532957, payout: 41339244, autoAds: 588038 },
  })
  expect(report.profit).toBe(8581204)
  expect(report.products).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'Kaos Padi', actualUnits: 0, estimatedUnits: 238, cost: 37000, hpp: 8806000 }),
    expect.objectContaining({ name: 'Kaos Taped', estimatedUnits: 138 }),
    expect.objectContaining({ name: 'Kaos Bape', estimatedUnits: 104 }),
    expect.objectContaining({ name: 'Kaos Pulau Batu', estimatedUnits: 77 }),
  ]))
  expect(report.products.reduce((total, row) => total + row.hpp, 0)).toBe(report.hpp)
  expect(report.costCatalog.find(row => row.product.productId === '0001')?.resolved?.cost).toBe(37000)
  expect(report).toMatchObject({ actualUnits: 0, estimatedUnits: 722, roasStatus: 'estimated' })
  expect(report.feeBreakdown).toEqual(expect.arrayContaining([
    { name: 'Biaya Admin', amount: -343500 }, { name: 'Subsidi', amount: 171750 },
  ]))
  expect(report.margin! * 100).toBeCloseTo(16.04, 2)
  expect(report.roas).toBeCloseTo(8.07, 2)
  expect(report.adRoas).toBeCloseTo(8.23, 2)
  expect(report.products.reduce((total, p) => total + p.directAds, 0)).toBe(report.ads)
  expect(report.daily.every(day => day.ads === 0)).toBe(true)
  expect(report.warnings.join(' ')).toMatch(/cakupan berbeda|cakupan tanggal/i)
}, 30_000)

it('menjaga Adjustment terpisah, mencegah tumpang tindih, dan memulihkan backup yang diperluas', async () => {
  const { store } = await fixture()
  store.shopee = {
    ...store.shopee, estimateUnits: true, includeAdjustments: true,
    adjustments: [...store.shopee!.adjustments!, ...store.shopee!.adjustments!, { date: '2026-11-29', name: 'Kompensasi', amount: 5000, order: 'SYN-0' }],
  }
  const roundTrip = restore(JSON.parse(JSON.stringify({ version: 1, state: { stores: [store], active: store.id } }))).stores[0]
  expect(roundTrip.ads[0].spend).toBe(442139.25)
  expect(roundTrip.costs).toHaveLength(15)
  const report = analyze(roundTrip)
  expect(report).toMatchObject({ compensation: 142751, appliedAdjustment: 137751, net: 8718955 })
  const noAds = analyze({ ...roundTrip, ads: [] })
  expect(noAds).toMatchObject({ ads: 0, profit: 15213282, netStatus: 'estimated' })
  const partial = analyze(roundTrip, { from: '2026-11-01', to: '2026-11-30' })
  expect(partial.adCount).toBe(0)
  expect(partial.warnings.join(' ')).toMatch(/Filter memotong/)
})

it('mencocokkan kuantitas aktual dan retur dari orders tanpa membaca data pembeli', async () => {
  const { store, orderHeader } = await fixture()
  const row = ['SYN-35', 'Selesai', 'Pengembalian', '2026-11-06', 'PARENT', 'Produk 0006', 'VARIANT', 'Hijau', 90000, 80000, 4, 1, 320000, '2026-11-07', '0001', 'SYNTHETIC-PRIVATE']
  const file = xlsxFile(workbook([['orders', [[...orderHeader, 'ID Produk', 'Alamat Pembeli'], row]]]), ordersFilename)
  const result = parseShopee(await readReport(file), ordersFilename)!
  expect(result.result.rows).toMatchObject([{ sku: 'VARIANT', parentSku: 'PARENT', quantity: 4, returned: 1, completedAt: '2026-11-07' }])
  expect(JSON.stringify(result.result)).not.toContain('SYNTHETIC-PRIVATE')
  const report = analyze({ ...store, orders: result.result.rows as Order[] })
  expect(report).toMatchObject({ orderedUnits: 4, returnedUnits: 1, units: 3, hppUnits: 4, hpp: 148000 })
  expect(report.warnings).toContain('Status masuk kembali ke stok belum tersedia. HPP tetap dibebankan untuk unit retur terkait.')
})

it('mempertahankan sen iklan tanpa Product ID dan mengecualikan file agregat tumpang tindih', async () => {
  const { store } = await fixture()
  store.ads = [
    { date: '2026-11-01', periodEnd: '2026-11-30', spend: 123.37, attributed: 200.55, name: 'Iklan toko' },
    { date: '2026-11-15', periodEnd: '2026-12-15', spend: 900, attributed: 2000, name: 'Iklan toko periode tumpang tindih' },
  ]
  const report = analyze(store)
  expect(report.ads).toBeCloseTo(123.37, 6)
  expect(report.estimatedAds).toBeCloseTo(123.37, 6)
  expect(report.adRoas).toBeCloseTo(200.55 / 123.37, 6)
  expect(report.warnings.join(' ')).toMatch(/bertumpang tindih/)
})

it('menghitung ulang total ketika nilai payout di workbook berubah dan merekonsiliasi iklan yang belum teralokasi', async () => {
  const { store } = await fixture(1200)
  store.shopee = { ...store.shopee, estimateUnits: true }
  const before = analyze(store)
  expect(before.shopee?.payout).toBe(41340444)
  expect(before.profit).toBe(8582404)
  store.ads.push({ date: '2026-11-10', periodEnd: '2026-12-10', productId: 'ID-TIDAK-COCOK', spend: 123.45 })
  const after = analyze(store)
  expect(after.profit).toBeCloseTo(before.profit - 123.45, 5)
  expect(after.reconciliation).toEqual({ productProfit: before.profit, unallocatedAds: 123.45, otherUnallocated: 0, difference: 0 })
  expect(after.products.find(row => row.productId === 'ID-TIDAK-COCOK')).toMatchObject({ isProduct: false, directAds: 0 })
})

it('mengimpor ulang tanpa menambah baris dan menghapus satu jenis laporan tanpa menghapus HPP', async () => {
  const { saveReport, deleteReport } = await import('./reports')
  const { store, income } = await fixture()
  const receipt = { filename: incomeFilename, rows: income.result.rows.length, ...income.period }
  const first = saveReport({ ...store, income: [] }, 'income', income.result.rows, false, receipt, income.options)
  expect(first.reportImports?.income).toHaveLength(1)
  const repeated = saveReport(first, 'income', income.result.rows, false, receipt, income.options)
  expect(repeated.income).toHaveLength(1409)
  expect(repeated.shopee?.adjustments).toHaveLength(1)
  expect(repeated.reportImports?.income).toHaveLength(1)
  const removed = deleteReport(repeated, 'income')
  expect(removed.income).toHaveLength(0)
  expect(removed.costs).toEqual(first.costs)
  expect(removed.ads).toEqual(first.ads)
  expect(removed.shopee?.adjustments).toEqual([])
})


it.skipIf(!existsSync('data-private/Income.sudah dilepas.id.20261101_20261130.xlsx'))('memvalidasi empat file asli dan benchmark laporan November', async () => {
  const file = (name: string) => new File([readFileSync(`data-private/${name}`)], name)
  const incomeFile = file(incomeFilename)
  const ordersFile = file(ordersFilename)
  const adsFile = file(adsFilename)
  const balanceFile = file('riwayat isi saldo.csv')

  const income = parseShopee(await readReport(incomeFile), incomeFilename)!
  const orders = parseShopee(await readReport(ordersFile), ordersFilename)!
  const ads = parseShopee(await readReport(adsFile), adsFilename)!
  const balance = parseShopee(await readReport(balanceFile), balanceFile.name)!

  expect(income.result.errors).toEqual([])
  const incomeRows = income.result.rows as Income[]
  expect(incomeRows.filter(row => row.shopee?.level === 'Order')).toHaveLength(687)
  expect(incomeRows.filter(row => row.shopee?.level === 'Sku')).toHaveLength(722)
  const orderRows = incomeRows.filter(row => row.shopee?.level === 'Order')
  expect(orderRows.reduce((sum, row) => sum + row.shopee!.gross, 0)).toBe(53502961)
  expect(orderRows.reduce((sum, row) => sum + Math.abs(row.refund ?? 0), 0)).toBe(532957)
  expect(orderRows.reduce((sum, row) => sum + row.shopee!.payout, 0)).toBe(41339244)
  expect(orderRows.reduce((sum, row) => sum + Math.abs(row.autoAds ?? 0), 0)).toBe(588038)
  expect(orders.kind).toBe('orders')
  expect(orders.result.errors).toEqual(['Laporan kosong.'])

  expect(ads.result.errors).toEqual([])
  expect(ads.result.rows.length).toBeGreaterThan(0)
  expect(balance.kind).toBe('balance')
  expect(balance.result.errors).toEqual([])
  const balanceRows = balance.result.rows as AdBalance[]
  expect(balanceRows).toHaveLength(214)
  expect(balanceRows.reduce((sum, row) => sum + row.amount, 0)).toBe(-32437)

  const store = newStore('Validasi asli')
  store.income = incomeRows
  store.ads = ads.result.rows as Ad[]
  store.adBalances = balanceRows
  store.shopee = income.options
  store.shopee = { ...store.shopee, estimateUnits: true }
  const productCosts = new Map<string, number>()
  for (const row of incomeRows) {
    const sku = row.shopee
    if (!sku?.productId) continue
    const name = sku.name ?? ''
    const cost = /celana\s*kolor/i.test(name) ? 15000 : /kupluk/i.test(name) ? 11000 : 37000
    productCosts.set(sku.productId, cost)
  }
  store.costs = [...productCosts].map(([productId, cost]) => ({ productId, cost }))
  store.adTax = { rate: 11, costIncludesVat: false }
  store.expenses = [{
    id: 'operasional-asli', date: '2026-11-01', name: 'Ongkos Belanja Kain',
    amount: 200000, classification: 'operating',
  }]
  const report = analyze(store, { from: '2026-11-01', to: '2026-11-30', basis: 'settlement' })
  expect(report.shopee).toMatchObject({
    orderRows: 687,
    skuRows: 722,
    gross: 53502961,
    refund: 532957,
    payout: 41339244,
    autoAds: 588038,
  })
  expect(report.platformFees).toBe(11042722)
  expect(report.adBalance).toMatchObject({
    automaticTopUp: 6750000,
    incomeTopUp: 534170,
    freeCredit: 519147,
    spend: 7835754,
  })
  expect(report).toMatchObject({
    revenue: 53502961,
    hpp: 26286000,
    profit: 6943595,
    net: 6743595,
    expense: 200000,
    units: 722,
  })
  expect(report.adTax).toMatchObject({
    paidBeforeVat: 7835754,
    vat: 861933,
    effectiveCost: 8697687,
  })
  expect(report.profitability).toMatchObject({
    contribution: 15641282,
    afterAds: 6943595,
    netProfit: 6743595,
  })
  expect(report.profitability.afterAdsPerUnit).toBeCloseTo(9617.17, 1)
  expect(report.profitability.netPerUnit).toBeCloseTo(9340.16, 1)
  expect(report.profitability.afterAdsMargin).toBeCloseTo(0.1298, 4)
  expect(report.profitability.netMargin).toBeCloseTo(0.1260, 4)
  expect(report.roas).toBeCloseTo(6.15, 2)
  expect(report.adBalance.incomeTopUp - report.shopee!.autoAds).toBe(-53868)
})

it('menampilkan metrik benchmark Ringkasan sebagai estimasi dengan 722 unit dan periode berbeda', async () => {
  const { summary, netDisplay } = await import('./Dashboard')
  const { store } = await fixture()
  store.shopee = { ...store.shopee, estimateUnits: true, adjustments: [] }
  store.targetProfitPerUnit = 10000
  const report = analyze(store)
  expect(report).toMatchObject({
    revenue: 53502961, units: 722, hpp: 26714000, platformFees: 11042722, refund: 532957, ads: 6632078,
    expenseKnown: false, comparablePeriods: false, netStatus: 'estimated', compensationKnown: false, otherAdjustmentsKnown: false,
    profitability: {
      contribution: 15213282, afterAds: 8581204, targetTotal: 7220000, maxAdSpend: 7993282,
      expensePerUnit: null, hppPerUnit: 37000,
    },
  })
  expect(report.profitability.afterAdsMargin).toBeCloseTo(0.1604, 4)
  expect(report.profitability.afterAdsPerUnit).toBeCloseTo(11885.32)
  expect(report.profitability.breakEven).toBeCloseTo(3.52)
  expect(report.profitability.targetRoas).toBeCloseTo(6.69)
  const values = Object.fromEntries(summary(report))
  expect(values['Margin keuntungan setelah iklan']).toBe('16,04% · ESTIMASI')
  expect(values['Rata-rata keuntungan setelah iklan per unit']).toMatch(/11\.885 · ESTIMASI/)
  expect(values['Break-even blended ROAS']).toBe('3,52× · ESTIMASI')
  expect(values['Target blended ROAS']).toBe('6,69× · ESTIMASI')
  expect(values['Biaya operasional per unit']).toBe('Belum dicatat')
  expect(values['Kompensasi tercatat']).toBe('Belum tersedia')
  expect(values['Penyesuaian lainnya tercatat']).toBe('Belum tersedia')
  expect(netDisplay(report)).toMatchObject({ label: 'Laba bersih belum dapat ditetapkan', value: '—' })

  store.expenses = [{ id: 'nol', date: '2026-11-10', name: 'Biaya nol terkonfirmasi', amount: 0 }]
  store.shopee.adjustments = [{ name: 'Kompensasi', date: '2026-11-10', amount: 0 }]
  const explicitZero = analyze(store)
  expect(explicitZero.profitability.expensePerUnit).toBe(0)
  expect(explicitZero.compensationKnown).toBe(true)
  expect(Object.fromEntries(summary(explicitZero))['Kompensasi tercatat']).toMatch(/Rp\s0/)
  expect(netDisplay(explicitZero).label).toBe('Laba bersih (estimasi)')

  store.expenses = [
    { id: 'biaya-operasional', date: '2026-11-10', name: 'Operasional uji', amount: 2000000, classification: 'operating' },
    { id: 'biaya-hpp', date: '2026-11-10', name: 'Biaya sudah di HPP', amount: 240000, classification: 'hpp' },
  ]
  const withExpenses = analyze(store)
  expect(withExpenses).toMatchObject({ expense: 2000000, netStatus: 'estimated', profitLoss: { operatingProfit: 6581204 } })
  expect(withExpenses.profitLoss.operatingProfit).toBe(report.profit - 2000000)
})
