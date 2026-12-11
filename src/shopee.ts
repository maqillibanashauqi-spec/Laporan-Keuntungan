import { date, normalize, rupiah, str, type ParseResult, type Sheet } from './importer'
import { isoDate, type Adjustment, type Ad, type AdBalance, type AdBalanceKind, type Income, type IncomeCheck, type Kind, type Order, type ShopeeOptions, type SupportingCheck } from './model'

const column = (header: unknown[], ...aliases: string[]) => {
  const names = aliases.map(normalize)
  return header.findIndex(value => names.includes(normalize(value)))
}
const periodFromName = (filename: string) => {
  const match = /(\d{4})(\d{2})(\d{2})[-_](\d{4})(\d{2})(\d{2})/.exec(filename)
  if (!match) return undefined
  const from = match.slice(1, 4).join('-')
  const to = match.slice(4, 7).join('-')
  return isoDate(from) && isoDate(to) && from <= to ? { from, to } : undefined
}
const missing = (value: unknown) => !str(value) || /^[-–—]+$/.test(str(value))
function valueOf(row: unknown[], index: number) {
  const value = row[index]
  return missing(value) ? undefined : str(value)
}
function amount(value: unknown, format: 'id' | 'intl', required = false) {
  if (missing(value)) {
    if (required) throw new Error('Nominal wajib kosong.')
    return undefined
  }
  const parsed = rupiah(value, format)
  if (!Number.isSafeInteger(Math.round(parsed))) throw new Error('Nominal di luar batas presisi.')
  return parsed
}
function quantity(value: unknown) {
  const n = amount(value, 'id')
  if (n !== undefined && (!Number.isSafeInteger(n) || n < 0)) throw new Error('Unit harus bilangan bulat nonnegatif.')
  return n
}
const xlsxMoney = (value: unknown, required = false) => {
  const n = amount(value, 'id', required)
  return n === undefined ? undefined : Math.round(n)
}
type NativeResult = { kind: Kind; sheet: string; header: number; result: ParseResult; period?: { from: string; to: string }; options?: ShopeeOptions; notes: string[] }
function parseRows<T>(sheet: Sheet, header: number, parse: (row: unknown[], index: number) => T, marker?: number) {
  const rows: T[] = []
  const errors: string[] = []
  sheet.rows.slice(header + 1).forEach((row, i) => {
    if (row.every(missing)) return
    if (marker !== undefined && missing(row[marker]) && row.every((value, index) => index === 0 || missing(value))) return
    try { rows.push(parse(row, i + header + 2)) }
    catch (error) { errors.push(`Baris ${i + header + 2} · ${(error as Error).message}`) }
  })
  if (!rows.length) errors.unshift(errors.length ? 'Tidak ada transaksi valid.' : 'Laporan kosong.')
  return { rows, errors }
}
function parseIncome(sheet: Sheet, header: number) {
  const titles = sheet.rows[header]
  const col = (...names: string[]) => column(titles, ...names)
  const level = col('Lihat berdasarkan')
  const order = col('No. Pesanan')
  const created = col('Waktu Pesanan Dibuat')
  const released = col('Tanggal Dana Dilepaskan')
  const gross = col('Harga Produk')
  const payout = col('Total Penghasilan')
  const refund = col('Jumlah Pengembalian Dana ke Pembeli')
  const autoAds = col('Biaya Isi Saldo Otomatis (dari Penghasilan)')
  const sku = col('Nomor Referensi SKU', 'SKU', 'SKU Produk')
  const variationId = col('ID Variasi', 'Variation ID', 'Model ID')
  const variation = col('Nama Variasi', 'Variasi')
  const line = col('ID Baris Pesanan', 'Order Item ID', 'Item Line ID')
  const application = col('No. Pengajuan')
  const product = col('ID Produk')
  const name = col('Nama Produk')
  if ([level, order, created, released, gross, payout, refund, autoAds, application, product, name].some(i => i < 0)) {
    return { rows: [], errors: ['Header Penghasilan Shopee belum lengkap. Periksa worksheet Penghasilan dan baris header.'] }
  }
  const orderDates = new Map<string, { released: string; created: string; reference?: string }[]>()
  for (const row of sheet.rows.slice(header + 1)) {
    if (normalize(row[level]) !== 'order') continue
    try {
      const key = str(row[order])
      const dates = orderDates.get(key) ?? []
      dates.push({ released: date(row[released]), created: date(row[created]), reference: valueOf(row, application) })
      orderDates.set(key, dates)
    } catch { /* The transaction validator reports invalid dates. */ }
  }
  const parsed = parseRows<Income>(sheet, header, row => {
    const type = normalize(row[level])
    const id = valueOf(row, order)
    if (!id || (type !== 'order' && type !== 'sku')) throw new Error('Nomor pesanan atau jenis baris Order/Sku tidak valid.')
    const grossValue = xlsxMoney(row[gross], type === 'order') ?? 0
    const payoutValue = xlsxMoney(row[payout], type === 'order') ?? 0
    const components: Record<string, number> = {}
    for (let i = 11; i < 38; i++) {
      const title = str(titles[i])
      if (!title) continue
      const n = xlsxMoney(row[i])
      if (n !== undefined) components[`${i + 1} · ${title}`] = n
    }
    const reference = valueOf(row, application)
    const candidates = (orderDates.get(id) ?? []).filter(entry => !reference || entry.reference === reference)
    const inherit = (key: 'released' | 'created') => {
      const values = new Set(candidates.map(entry => entry[key]))
      if (values.size !== 1) throw new Error('Tanggal pada baris Sku kosong dan tidak dapat dipasangkan secara unik dengan Order.')
      return [...values][0]
    }
    return {
      order: id, date: type === 'sku' && missing(row[released]) ? inherit('released') : date(row[released]), fees: 0,
      refund: xlsxMoney(row[refund]), autoAds: xlsxMoney(row[autoAds]),
      shopee: {
        level: type === 'order' ? 'Order' : 'Sku', orderDate: type === 'sku' && missing(row[created]) ? inherit('created') : date(row[created]), gross: grossValue, payout: payoutValue, components,
        application: reference, productId: valueOf(row, product), name: valueOf(row, name),
        sku: valueOf(row, sku), variationId: valueOf(row, variationId), variation: valueOf(row, variation), lineId: valueOf(row, line),
      },
    }
  }, level)
  const occurrences = new Map<string, number>()
  for (const row of parsed.rows) {
    const key = JSON.stringify(row)
    const occurrence = (occurrences.get(key) ?? 0) + 1
    occurrences.set(key, occurrence)
    row.entryId = JSON.stringify([key, occurrence])
  }
  return parsed
}
function parseOrders(sheet: Sheet, header: number) {
  const titles = sheet.rows[header]
  const col = (...names: string[]) => column(titles, ...names)
  const order = col('No. Pesanan')
  const created = col('Waktu Pesanan Dibuat')
  const subtotal = col('Subtotal Pesanan')
  const sold = col('Harga Setelah Diskon')
  const units = col('Jumlah')
  const returned = col('Returned quantity', 'Jumlah Dikembalikan', 'Jumlah Retur')
  const restocked = col('Unit Kembali ke Stok', 'Restocked Quantity')
  const productId = col('ID Produk', 'Product ID')
  const variationId = col('ID Variasi', 'Variation ID', 'Model ID')
  const lineId = col('ID Baris Pesanan', 'Order Item ID', 'Item Line ID')
  const status = col('Status Pesanan')
  const returnStatus = col('Status Pembatalan/ Pengembalian')
  const parentSku = col('SKU Induk')
  const sku = col('Nomor Referensi SKU')
  const name = col('Nama Produk')
  const variant = col('Nama Variasi')
  const original = col('Harga Awal')
  const complete = col('Waktu Pesanan Selesai')
  return parseRows<Order>(sheet, header, row => {
    const id = valueOf(row, order)
    if (!id) throw new Error('Nomor pesanan kosong.')
    const count = quantity(row[units])
    const returnedCount = quantity(row[returned])
    const restockedCount = quantity(row[restocked])
    if (restockedCount !== undefined && restockedCount > (returnedCount ?? 0)) throw new Error('Unit kembali ke stok melebihi unit retur.')
    if (count !== undefined && returnedCount !== undefined && returnedCount > count) throw new Error('Unit retur melebihi unit terjual.')
    const salePrice = xlsxMoney(row[sold])
    const revenue = xlsxMoney(row[subtotal]) ?? (count !== undefined && salePrice !== undefined ? count * salePrice : undefined)
    if (revenue === undefined) throw new Error('Subtotal atau harga × unit tidak tersedia.')
    const completed = row[complete]
    return {
      order: id, productId: valueOf(row, productId), variationId: valueOf(row, variationId), lineId: valueOf(row, lineId), date: date(row[created]), status: valueOf(row, status), returnStatus: valueOf(row, returnStatus),
      parentSku: valueOf(row, parentSku), sku: valueOf(row, sku) ?? valueOf(row, parentSku),
      name: valueOf(row, name), variation: valueOf(row, variant), quantity: count, returned: returnedCount, restocked: restockedCount,
      originalPrice: xlsxMoney(row[original]), salePrice, revenue,
      completedAt: missing(completed) ? undefined : date(completed),
    }
  }, order)
}
function parseBalance(sheet: Sheet, header: number) {
  const titles = sheet.rows[header]
  const col = (...names: string[]) => column(titles, ...names)
  const sequence = col('Urutan')
  const timestamp = col('Waktu', 'Tanggal Transaksi', 'Tanggal', 'Date', 'Time')
  const description = col('Deskripsi', 'Keterangan', 'Catatan', 'Rincian')
  const amount = col('Jumlah', 'Nominal', 'Amount', 'Nilai')
  const parsed = parseRows<AdBalance>(sheet, header, row => {
    const text = [valueOf(row, description), valueOf(row, col('Catatan'))].filter(Boolean).join(' ')
    const normalized = normalize(text)
    let kind: AdBalanceKind = 'other'
    if (/roas.*protection|protection.*roas|saldo.*gratis|gratis.*saldo|free.*credit|free.*balance/.test(normalized)) kind = 'free_roas'
    else if (/penghasilan|hasil.*penjualan|dari.*penghasilan/.test(normalized)) kind = 'topup_income'
    else if (/otomatis|auto.*top|top.*auto/.test(normalized)) kind = 'topup_auto'
    else if (/isi.*saldo|top.?up|recharge|deposit|pengisian/.test(normalized)) kind = 'topup_manual'
    else if (/bonus|reward|kredit|gratis|promotion/.test(normalized)) kind = 'bonus'
    else if (/refund|kembali|pengembalian/.test(normalized)) kind = 'refund'
    else if (/deduction|pemakaian|penggunaan|iklan|advertising|ad.*cost|biaya/.test(normalized) && xlsxMoney(row[amount])! < 0) kind = 'ad_spend'
    const net = xlsxMoney(row[amount], true)!
    return {
      date: date(row[timestamp]), kind, amount: net, description: valueOf(row, description),
      entryId: valueOf(row, sequence),
    }
  }, sequence)
  return parsed
}

const adColumns = {
  views: 'Dilihat', clicks: 'Jumlah Klik', conversions: 'Konversi', directConversions: 'Konversi Langsung',
  sold: 'Produk Terjual', directSold: 'Terjual Langsung', sourceRoas: 'Efektifitas Iklan', sourceDirectRoas: 'Efektivitas Langsung',
}
function adPeriod(sheet: Sheet, header: number) {
  const metadata = sheet.rows.slice(0, header).find(row => /^periode\b/i.test(str(row[0])))
  const values = metadata?.map(str).join(' ').match(/\d{4}-\d{2}-\d{2}|\d{1,2}[./_-]\d{1,2}[./_-]\d{4}/g) ?? []
  if (values.length !== 2) return undefined
  try {
    const parsed = values.map(value => date(/^\d{4}-/.test(value) ? value : value.replace(/[._]/g, '/')))
    const [from, to] = parsed
    return from <= to ? { from, to } : undefined
  } catch { return undefined }
}
function parseAds(sheet: Sheet, header: number, period: { from: string; to: string }) {
  const titles = sheet.rows[header]
  const col = (...names: string[]) => column(titles, ...names)
  const name = col('Nama Iklan')
  const status = col('Status')
  const type = col('Jenis Iklan')
  const product = col('Kode Produk')
  const sku = col('SKU', 'SKU Produk', 'Nomor Referensi SKU')
  const variationId = col('ID Variasi', 'Variation ID')
  const spend = col('Biaya')
  const attributed = col('Omzet Penjualan')
  const direct = col('Penjualan Langsung (GMV Langsung)')
  const metrics = Object.entries(adColumns).map(([key, title]) => [key, col(title)] as const)
  const parsed = parseRows<Ad>(sheet, header, row => {
    const adName = valueOf(row, name)
    if (!adName) throw new Error('Nama Iklan kosong.')
    const cost = amount(row[spend], 'intl')
    return {
      name: adName, productId: valueOf(row, product), sku: valueOf(row, sku), variationId: valueOf(row, variationId), adStatus: valueOf(row, status), adType: valueOf(row, type),
      date: period.from, periodEnd: period.to, spend: cost ?? 0, spendMissing: cost === undefined || undefined,
      attributed: amount(row[attributed], 'intl'), directGmv: amount(row[direct], 'intl'),
      adMetrics: Object.fromEntries(metrics.flatMap(([key, i]) => {
        const n = amount(row[i], 'intl')
        return n === undefined ? [] : [[key, n]]
      })),
    }
  }, name)
  const occurrences = new Map<string, number>()
  for (const row of parsed.rows) {
    const key = JSON.stringify(row)
    const occurrence = (occurrences.get(key) ?? 0) + 1
    occurrences.set(key, occurrence)
    row.entryId = JSON.stringify([key, occurrence])
  }
  return parsed
}
function readAdjustment(sheet: Sheet | undefined, period: NativeResult['period'], notes: string[]) {
  if (!sheet) {
    notes.push('Worksheet Adjustment belum tersedia. Kompensasi dan penyesuaian belum dapat diverifikasi.')
    return []
  }
  const amountNames = ['Jumlah Penyesuaian', 'Total Penyesuaian', 'Nilai Penyesuaian', 'Adjustment Amount', 'Jumlah Kompensasi', 'Nilai Kompensasi', 'Compensation Amount', 'Jumlah Penyesuaian (IDR)', 'Nilai Penyesuaian (IDR)', 'Jumlah Penyesuaian Dana', 'Nilai Adjustment']
  const candidate = sheet.rows.findIndex((row, i) => i < 50 && column(row, ...amountNames) >= 0)
  const header = candidate < 0 ? 12 : candidate
  const titles = sheet.rows[header] ?? []
  const value = column(titles, ...amountNames, 'Jumlah', 'Amount')
  const compensationColumn = column(titles, 'Jumlah Kompensasi', 'Nilai Kompensasi', 'Compensation Amount')
  const description = column(titles, 'Jenis Penyesuaian', 'Alasan Penyesuaian', 'Deskripsi', 'Jenis', 'Adjustment Type', 'Keterangan', 'Tipe Penyesuaian', 'Detail Penyesuaian')
  const timestamp = column(titles, 'Tanggal Penyesuaian', 'Waktu Penyesuaian', 'Tanggal', 'Adjustment Date')
  const order = column(titles, 'No. Pesanan', 'Nomor Pesanan', 'Order ID')
  const reference = column(titles, 'No. Pengajuan', 'ID Penyesuaian', 'No. Referensi', 'Adjustment ID')
  if (value < 0) {
    notes.push('Kolom nominal Adjustment pada baris 13 belum dikenali. Penyesuaian belum dimasukkan.')
    return []
  }
  const parsed = parseRows<Adjustment>(sheet, header, row => {
    const label = valueOf(row, description)
    const name = value === compensationColumn && !/kompensasi|compensation/i.test(label ?? '')
      ? ['Kompensasi', label].filter(Boolean).join(' · ') : label ?? 'Penyesuaian'
    return {
      amount: xlsxMoney(row[value], true)!, name,
      date: missing(row[timestamp]) ? undefined : date(row[timestamp]),
      order: valueOf(row, order), reference: valueOf(row, reference), periodStart: period?.from, periodEnd: period?.to,
    }
  })
  notes.push(...parsed.errors.filter(message => message !== 'Laporan kosong.').map(message => `Adjustment · ${message}`))
  if (parsed.rows.some(row => !row.date && (!row.periodStart || !row.periodEnd))) {
    notes.push('Sebagian baris Adjustment tidak memiliki tanggal atau periode laporan sehingga belum dapat dimasukkan ke periode analisis.')
  }
  return parsed.rows
}
function readSummary(sheet: Sheet | undefined, period: NativeResult['period'], notes: string[]) {
  if (!sheet || !period) return []
  const check: IncomeCheck = { periodStart: period.from, periodEnd: period.to }
  const grossLabels = ['Harga Produk', 'Omzet Kotor', 'Total Harga Produk', 'Total Penjualan Kotor', 'Gross Sales']
  const payoutLabels = ['Total Penghasilan', 'Dana Cair', 'Total Dana Dilepaskan', 'Penghasilan yang Dilepaskan', 'Total Income', 'Escrow Amount']
  const tryAmount = (value: unknown) => {
    try { return xlsxMoney(value) } catch { return undefined }
  }
  for (const [i, row] of sheet.rows.entries()) {
    const grossCol = column(row, ...grossLabels)
    const payoutCol = column(row, ...payoutLabels)
    if (grossCol >= 0 && payoutCol >= 0) {
      const next = sheet.rows[i + 1] ?? []
      check.gross ??= tryAmount(next[grossCol])
      check.payout ??= tryAmount(next[payoutCol])
      continue
    }
    for (const [key, index] of [['gross', grossCol], ['payout', payoutCol]] as const) {
      if (index < 0 || check[key] !== undefined) continue
      check[key] = row.slice(index + 1).map(tryAmount).find(n => n !== undefined)
    }
  }
  if (check.gross !== undefined || check.payout !== undefined) return [check]
  notes.push('Nominal pembanding worksheet Summary belum dikenali.')
  return []
}
function readSupportingCheck(sheet: Sheet, worksheet: SupportingCheck['worksheet'], period: NativeResult['period']): SupportingCheck {
  const labels = worksheet === 'Seller Fee'
    ? ['Total Seller Fee', 'Seller Fee Total', 'Total Biaya Penjual']
    : ['Total Shipping Fee Discrepancy', 'Shipping Fee Discrepancy Total', 'Total Selisih Biaya Pengiriman', 'Total Selisih Ongkir']
  const amounts = sheet.rows.slice(0, 50).flatMap(row => {
    const index = column(row, ...labels)
    if (index < 0) return []
    return row.slice(index + 1).flatMap(value => {
      try {
        const amount = xlsxMoney(value)
        return amount === undefined ? [] : [amount]
      } catch { return [] }
    })
  })
  return { worksheet, periodStart: period?.from, periodEnd: period?.to, amount: amounts.length === 1 ? amounts[0] : undefined }
}
export function parseShopee(sheets: Sheet[], filename: string): NativeResult | undefined {
  const find = (name: string) => sheets.find(sheet => normalize(sheet.name) === normalize(name))
  const income = find('Penghasilan')
  if (income) {
    const header = income.rows.findIndex((row, i) => i < 50 && column(row, 'Lihat berdasarkan') >= 0 && column(row, 'No. Pesanan') >= 0)
    if (header >= 0 || /^income\./i.test(filename)) {
      const period = periodFromName(filename)
      const notes: string[] = []
      const result = header < 0 ? { rows: [], errors: ['Header worksheet Penghasilan belum dikenali.'] } : parseIncome(income, header)
      if (result.rows.length && !result.rows.some(row => row.shopee?.level === 'Order')) result.errors.push('Laporan Penghasilan tidak memiliki baris Order.')
      const adjustments = readAdjustment(find('Adjustment'), period, notes)
      const checks = readSummary(find('Summary'), period, notes)
      const supportingChecks = (['Seller Fee', 'Shipping Fee Discrepancy'] as const).flatMap(name => {
        const sheet = find(name)
        if (!sheet) return []
        notes.push(`Worksheet ${name} terdeteksi. Cakupan terhadap dana cair masih memerlukan verifikasi.`)
        return [readSupportingCheck(sheet, name, period)]
      })
      return { kind: 'income', sheet: income.name, header: Math.max(0, header), result, period, options: { adjustments, checks, supportingChecks, importNotes: notes }, notes }
    }
  }
  const orders = find('orders')
  if (orders && ['No. Pesanan', 'Waktu Pesanan Dibuat', 'Jumlah', 'Status Pesanan'].every(name => column(orders.rows[0] ?? [], name) >= 0)) {
    return { kind: 'orders', sheet: orders.name, header: 0, result: parseOrders(orders, 0), period: periodFromName(filename), notes: [] }
  }
  const csv = sheets.find(sheet => sheet.format === 'csv')
  if (csv) {
    const balanceHeader = csv.rows.findIndex((row, i) => i < 50 && ['Urutan', 'Waktu', 'Deskripsi', 'Jumlah'].every(name => column(row, name) >= 0))
    if (balanceHeader >= 0) {
      return {
        kind: 'balance',
        sheet: csv.name,
        header: balanceHeader,
        result: parseBalance(csv, balanceHeader),
        notes: [],
      }
    }
    const header = csv.rows.findIndex((row, i) => i < 50 && ['Nama Iklan', 'Kode Produk', 'Biaya', 'Omzet Penjualan'].every(name => column(row, name) >= 0))
    if (header >= 0 || normalize(csv.rows[0]?.[0]).includes('semualaporaniklancpcshopeeindonesia')) {
      const period = header >= 0 ? adPeriod(csv, header) : undefined
      const result = period ? parseAds(csv, header, period) : { rows: [], errors: [header < 0 ? 'Header CSV iklan Shopee belum dikenali.' : 'Metadata Periode iklan tidak tersedia atau tidak valid.'] }
      return { kind: 'ads', sheet: csv.name, header: Math.max(0, header), result, period, notes: [] }
    }
  }
}
