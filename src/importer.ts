import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import { isoDate, type Kind, type Rows } from './model'

type Field = { title: string; aliases: string[]; required?: boolean }
const field = (title: string, aliases: string[], required = false): Field => ({ title, aliases: [title, ...aliases], required })
const product = {
  productId: field('Product ID', ['ID Produk']),
  sku: field('SKU', ['SKU Variasi', 'SKU Reference No.']),
  variationId: field('Variation ID', ['ID Variasi']),
  name: field('Nama Produk', ['Product Name']),
  variation: field('Nama Variasi', ['Variation Name', 'Variasi']),
}
const order = field('Nomor Pesanan', ['Order ID', 'Order Number', 'No. Pesanan'], true)
export const fields: Record<Kind, Record<string, Field>> = {
  orders: {
    order, date: field('Tanggal Pesanan', ['Order Creation Date', 'Waktu Pesanan Dibuat'], true), ...product,
    quantity: field('Jumlah Unit', ['Quantity', 'Jumlah']), revenue: field('Omzet Baris Sebelum Refund', ['Line Revenue', 'Subtotal Produk'], true),
    status: field('Status Pesanan', ['Order Status']), lineId: field('ID Baris Pesanan', ['Order Item ID']),
    returned: field('Unit Retur', ['Returned Quantity']), restocked: field('Unit Kembali ke Stok', ['Restocked Quantity']),
  },
  income: {
    order, date: field('Tanggal Pencairan', ['Release Date', 'Escrow Release Date', 'Tanggal Dana Dilepaskan'], true),
    fees: field('Potongan Di Luar Refund dan Iklan', ['Marketplace Fees'], true),
    refund: field('Refund Aktual', ['Refund Amount']), autoAds: field('Saldo Iklan Otomatis', ['Auto Ads Deduction']),
    entryId: field('ID Pencairan', ['Settlement ID']),
  },
  ads: {
    date: field('Tanggal Iklan', ['Ad Date', 'Tanggal', 'Date'], true), ...product,
    spend: field('Biaya Iklan', ['Ad Spend', 'Expense', 'Pengeluaran'], true),
    attributed: field('Pendapatan Teratribusi', ['Attributed Revenue', 'GMV Iklan']), entryId: field('ID Baris Iklan', ['Ad Entry ID']),
  },
}
export type Sheet = { name: string; rows: unknown[][]; format?: 'csv' | 'xlsx' }
export type ParseResult<K extends Kind = Kind> = { rows: Rows[K][]; errors: string[] }
export const canSaveReport = (result: ParseResult) => result.rows.length > 0 && result.errors.length === 0
export type Mapping = Record<string, number>
export const normalize = (value: unknown) => String(value ?? '').toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '')
export const str = (value: unknown) => String(value ?? '').trim()
export async function readReport(file: File): Promise<Sheet[]> {
  if (/\.csv$/i.test(file.name)) {
    const content = (await file.text()).replace(/^\uFEFF/, '')
    const delimiter = /semua laporan iklan cpc|data\+keseluruhan\+iklan\+shopee/i.test(content.split('\n', 1)[0] + file.name) ? ',' : undefined
    const parsed = Papa.parse<unknown[]>(content, { skipEmptyLines: false, delimiter })
    if (parsed.errors.some(error => error.type !== 'Delimiter')) throw new Error('CSV tidak dapat dibaca. Periksa delimiter dan kutipan.')
    return [{ name: 'CSV', rows: parsed.data, format: 'csv' }]
  }
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Gunakan file XLSX atau CSV.')
  const book = XLSX.read(await file.arrayBuffer(), { cellDates: true, nodim: true })
  if (!book.SheetNames.length) throw new Error('Workbook tidak berisi worksheet.')
  return book.SheetNames.map(name => ({ name, format: 'xlsx', rows: XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', blankrows: true }) }))
}
export function mapColumns(kind: Kind, header: unknown[] = []): Mapping {
  return Object.fromEntries(Object.entries(fields[kind]).map(([key, definition]) => {
    const aliases = definition.aliases.map(normalize)
    return [key, header.findIndex(value => aliases.includes(normalize(value)))]
  }))
}
export function detect(sheets: Sheet[]) {
  let best = { sheet: 0, header: 0, kind: (sheets[0]?.format === 'csv' ? 'ads' : 'orders') as Kind, score: 0 }
  sheets.forEach((sheet, index) => sheet.rows.slice(0, 50).forEach((row, header) => {
    const kinds: Kind[] = sheet.format === 'csv' ? ['ads'] : ['orders', 'income', 'ads']
    for (const kind of kinds) {
      const mapping = mapColumns(kind, row)
      const required = Object.entries(fields[kind]).filter(([, f]) => f.required)
      if (required.some(([key]) => mapping[key] < 0)) continue
      const score = Object.values(mapping).filter(col => col >= 0).length
      if (score > best.score) best = { sheet: index, header, kind, score }
    }
  }))
  return best
}
export function date(value: unknown) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'), String(value.getDate()).padStart(2, '0')].join('-')
  }
  if (typeof value === 'number') {
    const cell = XLSX.SSF.parse_date_code(value)
    if (cell) {
      const result = [cell.y, String(cell.m).padStart(2, '0'), String(cell.d).padStart(2, '0')].join('-')
      if (isoDate(result)) return result
    }
  }
  const input = str(value)
  const plain = /^\d{4}-\d{2}-\d{2}(?:$|[T ])/u.test(input) ? input.slice(0, 10) : input
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:$| )/.exec(plain)
  const result = dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : plain
  if (!isoDate(result)) throw new Error('tanggal tidak dikenali')
  return result
}
export function rupiah(value: unknown, format: 'id' | 'intl' = 'id') {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const raw = str(value).replace(/^Rp\.?\s*/i, '').replace(/\s/g, '')
  const pattern = format === 'id' ? /^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/ : /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/
  if (!pattern.test(raw)) throw new Error('angka tidak valid untuk format yang dipilih')
  const amount = Number(format === 'id' ? raw.replaceAll('.', '').replace(',', '.') : raw.replaceAll(',', ''))
  if (!Number.isSafeInteger(Math.round(amount))) throw new Error('angka di luar batas presisi')
  return amount
}
export function parseReport<K extends Kind>(kind: K, sheet: Sheet, header: number, mapping: Mapping, format: 'id' | 'intl', sign: 1 | -1): ParseResult<K> {
  if (sheet.format === 'csv' && kind !== 'ads') return { rows: [], errors: ['File CSV digunakan untuk laporan Iklan. Gunakan XLSX untuk Pesanan atau Penghasilan.'] }
  const entries = Object.entries(fields[kind])
  const missing = entries.filter(([key, value]) => value.required && !(mapping[key] >= 0))
  const mapped = entries.map(([key]) => mapping[key]).filter(index => index >= 0)
  if (missing.length) return { rows: [] as Rows[K][], errors: [`Format belum dikenali. Petakan ${missing.map(([, f]) => f.title).join(', ')}.`] }
  if (new Set(mapped).size !== mapped.length) return { rows: [] as Rows[K][], errors: ['Gunakan kolom berbeda untuk setiap field.'] }
  const results: Rows[K][] = []
  const errors: string[] = []
  sheet.rows.slice(header + 1).forEach((row, i) => {
    if (mapped.every(index => !str(row[index]))) return
    const value = (key: string) => row[mapping[key]]
    const optional = (key: string) => str(value(key)) || undefined
    const amount = (key: string, required = false) => {
      if (!required && !str(value(key))) return undefined
      try { return Math.round(rupiah(value(key), format)) }
      catch { throw new Error(`${fields[kind][key].title} harus berupa angka yang sesuai format.`) }
    }
    const quantity = (key: string) => {
      if (!str(value(key))) return undefined
      const n = rupiah(value(key), format)
      if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${fields[kind][key].title} harus bilangan bulat nonnegatif.`)
      return n
    }
    try {
      const day = date(value('date'))
      const orderNumber = optional('order')
      if (kind !== 'ads' && !orderNumber) throw new Error('nomor pesanan kosong')
      const item = Object.fromEntries(Object.keys(product).map(key => [key, optional(key)]))
      if (kind === 'orders') {
        const units = quantity('quantity')
        const returned = quantity('returned')
        const restocked = quantity('restocked')
        if (restocked !== undefined && restocked > (returned ?? 0)) throw new Error('unit kembali ke stok melebihi unit retur')
        if (units !== undefined && returned !== undefined && returned > units) throw new Error('unit retur melebihi jumlah unit')
        results.push({ ...item, order: orderNumber!, date: day, revenue: amount('revenue', true)!, quantity: units, returned, restocked, status: optional('status'), lineId: optional('lineId') } as Rows[K])
      } else if (kind === 'income') {
        const refund = amount('refund')
        const autoAds = amount('autoAds')
        const signed = (n: number | undefined) => n === undefined ? undefined : n * sign
        results.push({ order: orderNumber!, date: day, fees: amount('fees', true)! * sign, refund: signed(refund), autoAds: signed(autoAds), entryId: optional('entryId') } as Rows[K])
      } else {
        results.push({ ...item, date: day, spend: amount('spend', true)!, attributed: amount('attributed'), entryId: optional('entryId') } as Rows[K])
      }
    } catch (error) {
      errors.push(`Baris ${header + i + 2} · ${(error as Error).message}`)
    }
  })
  if (!results.length) errors.unshift('Tidak ada transaksi valid. Periksa file, header, dan pemetaan kolom.')
  return { rows: results, errors }
}
