import type { Ad, Adjustment, Income, Order, Store } from './model'

export type ShopeeRow = Income & { shopee: NonNullable<Income['shopee']> }
export const isShopeeIncome = (row: Income): row is ShopeeRow => row.shopee !== undefined
export const reportDate = (row: ShopeeRow, settlement: boolean) => settlement ? row.date : row.shopee.orderDate
const sum = <T>(rows: T[], value: (row: T) => number) => rows.reduce((total, row) => total + value(row), 0)
export const grossOf = (rows: ShopeeRow[]) => sum(rows, r => r.shopee.gross)
export const payoutOf = (rows: ShopeeRow[]) => sum(rows, r => r.shopee.payout)
export const adsBalanceOf = (rows: ShopeeRow[]) => sum(rows, r => r.autoAds ?? 0)

export function selectAds(rows: Ad[], from: string | undefined, to: string | undefined, warn: (message: string) => void) {
  const periods = new Map<string, { from: string; to: string }>()
  const skipped = new Set<string>()
  const selected: Ad[] = []
  for (const row of rows) {
    if (!row.periodEnd) {
      if ((!from || row.date >= from) && (!to || row.date <= to)) selected.push(row)
      continue
    }
    if ((from && row.periodEnd < from) || (to && row.date > to)) continue
    const key = `${row.date}/${row.periodEnd}`
    if (skipped.has(key)) continue
    if ((from && row.date < from) || (to && row.periodEnd > to)) {
      warn('Filter memotong periode agregat iklan. Biaya periode tersebut tidak dimasukkan karena data harian tidak tersedia.')
      skipped.add(key)
      continue
    }
    if (!periods.has(key) && [...periods.values()].some(p => row.date <= p.to && row.periodEnd! >= p.from)) {
      warn('Periode laporan iklan bertumpang tindih. Periode agregat yang lebih dahulu tersimpan dipakai.')
      skipped.add(key)
      continue
    }
    periods.set(key, { from: row.date, to: row.periodEnd })
    selected.push(row)
  }
  if (!periods.size) return selected
  return selected.filter(row => {
    if (row.periodEnd || ![...periods.values()].some(p => row.date >= p.from && row.date <= p.to)) return true
    warn('Detail iklan bertumpang tindih dengan periode agregat dan dikeluarkan untuk menghindari hitung ganda.')
    return false
  })
}

export function matchOrderLines(skuRows: ShopeeRow[], orders: Order[]) {
  const text = (value?: string) => value?.trim().toLowerCase()
  const keys = ['lineId', 'productId', 'variationId', 'sku'] as const
  const matches = skuRows.map(({ shopee }) => {
    const candidates = orders.flatMap(order => {
      const orderKey = (key: typeof keys[number]) => key === 'lineId' && order.lineId?.startsWith('["{') ? undefined : order[key]
      if (keys.some(key => shopee[key] && orderKey(key) && shopee[key] !== orderKey(key))) return []
      if (shopee.variation && order.variation && text(shopee.variation) !== text(order.variation)) return []
      const score = keys.reduce((total, key, i) => total + (shopee[key] && shopee[key] === orderKey(key) ? 2 ** (4 - i) : 0), 0)
      const nameMatch = text(shopee.name) && text(shopee.name) === text(order.name)
      const variationMatch = text(shopee.variation) && text(shopee.variation) === text(order.variation)
      const singleWithoutName = skuRows.length === 1 && orders.length === 1 && (!text(shopee.name) || !text(order.name))
      if (!score && !nameMatch && !singleWithoutName) return []
      return [{ order, score: score + Number(Boolean(variationMatch)) }]
    })
    const best = Math.max(...candidates.map(row => row.score))
    return candidates.filter(row => row.score === best).map(row => row.order)
  })
  // Overlapping candidates remain unresolved until the reports supply a unique identity.
  return matches.map(lines => lines.filter(line => matches.filter(candidates => candidates.includes(line)).length === 1))

}

export function adjustmentTotals(store: Store, income: ShopeeRow[], within: (date: string) => boolean) {
  const rows = (store.shopee?.adjustments ?? []).filter(row =>
    row.date ? within(row.date) : Boolean(row.periodStart && row.periodEnd && within(row.periodStart) && within(row.periodEnd)),
  )
  const seen = new Set<string>()
  const duplicate = (row: Adjustment) => row.reference
    ? JSON.stringify([row.reference, row.order, row.name])
    : JSON.stringify([row.date, row.order, row.name, row.amount, row.periodStart, row.periodEnd])
  const unique = rows.filter(row => {
    const key = duplicate(row)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const independent = unique.filter(row => !income.some(r => Boolean(
    row.order && row.order === r.order || row.reference && row.reference === r.shopee.application,
  )))
  const compensationRows = unique.filter(row => /kompensasi|compensation/i.test(row.name))
  const compensation = sum(compensationRows, row => row.amount)
  return {
    adjustment: sum(unique, row => row.amount),
    adjustmentKnown: unique.length > 0, compensationKnown: compensationRows.length > 0,
    otherAdjustmentsKnown: unique.length > compensationRows.length,
    compensation, otherAdjustments: sum(unique, row => row.amount) - compensation,
    appliedAdjustment: store.shopee?.includeAdjustments ? sum(independent, row => row.amount) : 0,
    pendingAdjustment: independent.length > 0 && !store.shopee?.includeAdjustments,
    possibleOverlap: independent.length !== unique.length,
  }
}

export function feeCategory(name: string) {
  const categories = [
    [/gratis.*ongkir.*xtra/i, 'Gratis Ongkir XTRA'],
    [/promo.*xtra/i, 'Promo XTRA'],
    [/administrasi|admin fee|biaya admin/i, 'Biaya administrasi'],
    [/proses.*pesanan|order processing/i, 'Biaya proses pesanan'],
    [/affiliate|afiliasi/i, 'Komisi affiliate'],
    [/diskon.*(?:seller|penjual)|(?:seller|penjual).*diskon|seller.*(?:discount|voucher)|voucher.*(?:seller|penjual)/i, 'Diskon seller'],
    [/refund|pengembalian dana/i, 'Refund'],
    [/isi saldo otomatis|auto.?top.?up/i, 'Saldo iklan otomatis'],
    [/biaya transaksi|transaction fee/i, 'Biaya transaksi'],
    [/biaya program|program fee/i, 'Biaya program'],
    [/pajak|\bppn\b|\bpph\b|\bvat\b/i, 'Pajak'],
    [/ongkir|pengiriman|shipping|subsidi/i, 'Ongkir dan subsidi'],
    [/layanan|service fee/i, 'Biaya layanan'],
  ] as const
  return categories.find(([pattern]) => pattern.test(name))?.[1] ?? 'Komponen lainnya'
}
