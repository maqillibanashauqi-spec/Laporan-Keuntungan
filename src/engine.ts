import { resolveCost, costCatalog } from './costs'
import { expenseTotals } from './expenses'
import { adPerformance, evaluateAds, profitPlanning } from './adMetrics'
import { adjustmentTotals, adsBalanceOf, feeCategory, grossOf, isShopeeIncome, matchOrderLines, payoutOf, reportDate, selectAds } from './shopeeFinance'
import { hasIdentity, identity, type Ad, type Expense, type Order, type Product, type Store } from './model'
type ResultStatus = 'unavailable' | 'estimated' | 'complete'
export type Range = { from?: string; to?: string; basis?: 'order' | 'settlement' }
type Totals = { orderedUnits: number; returnedUnits: number; hppUnits: number; embeddedRefund: number; refund: number; revenue: number; fees: number; ads: number; hpp: number; units: number; attributed: number; directAds: number; estimatedAds: number }
const zero = (): Totals => ({ orderedUnits: 0, returnedUnits: 0, hppUnits: 0, embeddedRefund: 0, refund: 0, revenue: 0, fees: 0, ads: 0, hpp: 0, units: 0, attributed: 0, directAds: 0, estimatedAds: 0 })
const totalKeys = Object.keys(zero()) as (keyof Totals)[]
const add = (target: Totals, row: Totals) => {
  for (const key of totalKeys) target[key] += row[key]
}
const divide = (a: number, b: number) => b > 0 ? a / b : null
export function adVatTotals(paidCost: number, setting?: import('./model').AdTaxSetting) {
  if (!setting) return { beforeVat: paidCost, vat: 0, total: paidCost, vatKnown: false, estimated: false }
  const rate = setting.rate === undefined ? 11 : setting.rate
  const normalizedRate = Number.isFinite(rate) ? Math.max(0, rate) / 100 : 0
  if (setting.costIncludesVat) {
    const beforeVat = normalizedRate > 0 ? Math.round(paidCost / (1 + normalizedRate)) : paidCost
    const vat = setting.actualVat !== undefined ? setting.actualVat : paidCost - beforeVat
    return { beforeVat, vat, total: paidCost, vatKnown: setting.actualVat !== undefined, estimated: setting.actualVat === undefined }
  }
  const vat = setting.actualVat !== undefined ? setting.actualVat : Math.round(paidCost * normalizedRate)
  return { beforeVat: paidCost, vat, total: paidCost + vat, vatKnown: setting.actualVat !== undefined, estimated: setting.actualVat === undefined }
}
const reportedAdSpendFallback = (rows: Ad[]) => rows.filter(row => !row.spendMissing).reduce((sum, row) => sum + row.spend, 0)
export function adBalanceReconciliation(rows: import('./model').AdBalance[]) {
  const sumKind = (kind: import('./model').AdBalanceKind) => rows.filter(row => row.kind === kind).reduce((sum, row) => sum + (row.kind === 'ad_spend' ? Math.abs(row.amount) : row.amount), 0)
  const positive = (kind: import('./model').AdBalanceKind) => sumKind(kind)
  const spend = sumKind('ad_spend')
  const opening = rows.map(row => row.balanceBefore).find(value => value !== undefined)
  const closing = [...rows].reverse().map(row => row.balanceAfter).find(value => value !== undefined)
  const additions = rows.filter(row => row.amount > 0).reduce((sum, row) => sum + row.amount, 0)
  const difference = opening === undefined || closing === undefined ? undefined : closing - opening - additions + spend
  return {
    opening, closing, additions, spend, freeCredit: positive('free_roas'),
    paidTopUp: positive('topup_manual') + positive('topup_auto'), manualTopUp: positive('topup_manual'),
    automaticTopUp: positive('topup_auto'), incomeTopUp: positive('topup_income'), bonus: positive('bonus'),
    refund: positive('refund'), other: positive('other'), difference,
  }
}
export const metrics = (x: Totals) => {
  const contribution = x.revenue - x.fees - x.hpp
  const profit = contribution - x.ads
  return { profit, margin: divide(profit, x.revenue), roas: divide(x.revenue, x.ads), adRoas: divide(x.attributed, x.ads), breakEven: contribution > 0 && x.revenue > 0 ? x.revenue / contribution : null, perUnit: divide(profit, x.units) }
}
export const groupBy = <T>(items: T[], key: (item: T) => string) => {
  const result = new Map<string, T[]>()
  for (const item of items) {
    const id = key(item)
    const group = result.get(id)
    if (group) group.push(item)
    else result.set(id, [item])
  }
  return result
}
export function allocate(amount: number, weights: number[]) {
  const total = weights.reduce((a, b) => a + b, 0)
  const scale = Number.isInteger(amount) ? 1 : 100
  const scaledAmount = Math.round(amount * scale)
  let previous = 0
  let cumulative = 0
  return weights.map(weight => {
    cumulative += total ? weight : 1
    const next = Math.round(scaledAmount * cumulative / (total || weights.length))
    const share = next - previous
    previous = next
    return share / scale
  })
}
function dedupe<T>(items: T[], key: (row: T) => string, label: string, warnings: Set<string>) {
  const seen = new Set<string>()
  return items.filter(item => {
    const id = key(item)
    if (seen.has(id)) {
      warnings.add(`Duplikat ${label} diabaikan. Baris identik tanpa ID unik memerlukan pemeriksaan.`)
      return false
    }
    seen.add(id)
    return true
  })
}
const matches = (p: Product, candidate: Product) => {
  const keys = ['productId', 'sku', 'variationId'] as const
  return keys.some(key => p[key] && p[key] === candidate[key]) && keys.every(key => !p[key] || !candidate[key] || p[key] === candidate[key])
}
const adMappingKey = (ad: Ad) => hasIdentity(ad)
  ? identity(ad)
  : JSON.stringify([ad.name ?? '', ad.adType ?? ''])

function reconcileAdTotals(ads: Ad[], markIncomplete: (message: string) => void, warnings: Set<string>) {
  const reconciled: Ad[] = []
  for (const rows of groupBy(ads, ad => JSON.stringify([ad.date, ad.periodEnd])).values()) {
    const totals = rows.filter(ad => !hasIdentity(ad) && /^(?:total(?: (?:iklan|toko|ads|spend|keseluruhan))?|jumlah keseluruhan|grand total)$/i.test(ad.name?.trim() ?? ''))
    if (!totals.length) {
      reconciled.push(...rows)
      continue
    }
    const details = rows.filter(ad => !totals.includes(ad))
    const [total] = totals
    if (totals.some(ad => ad.spend !== total.spend || ad.attributed !== total.attributed)) {
      markIncomplete(`Total iklan untuk ${total.date} berbeda antarbaris. Periksa cakupan dan ganti laporan yang tumpang tindih.`)
    }
    const detailSpend = details.reduce((sum, ad) => sum + ad.spend, 0)
    const detailAttributed = details.reduce((sum, ad) => sum + (ad.attributed ?? 0), 0)
    if (details.length) {
      warnings.add('Baris total iklan harian dikurangi biaya detail pada tanggal yang sama sebelum dialokasikan.')
      if (total.spend < detailSpend) markIncomplete(`Biaya detail iklan untuk ${total.date} melampaui baris total. Periksa cakupan laporan.`)
    }
    const remainder = (value: number | undefined, values: (number | undefined)[]) =>
      value === undefined || values.some(n => n === undefined) ? undefined : Math.max(0, value - values.reduce<number>((sum, n) => sum + n!, 0))
    reconciled.push(...details, {
      ...total,
      spend: details.length ? Math.max(0, total.spend - detailSpend) : total.spend,
      attributed: total.attributed === undefined ? undefined : details.length ? Math.max(0, total.attributed - detailAttributed) : total.attributed,
      directGmv: remainder(total.directGmv, details.map(ad => ad.directGmv)),
      adMetrics: Object.fromEntries(Object.entries(total.adMetrics ?? {}).flatMap(([key, value]) => {
        const residual = remainder(value, details.map(ad => ad.adMetrics?.[key]))
        return residual === undefined ? [] : [[key, residual]]
      })),
    })
  }
  return reconciled
}
function orderUnits(lines: Order[]) {
  if (!lines.length || lines.some(line => line.quantity === undefined)) return undefined
  const orderedUnits = lines.reduce((sum, line) => sum + line.quantity!, 0)
  const returnedUnits = lines.reduce((sum, line) => sum + (line.returned ?? 0), 0)
  const restocked = lines.reduce((sum, line) => sum + Math.min(line.restocked ?? 0, line.returned ?? 0), 0)
  return { orderedUnits, returnedUnits, units: orderedUnits - returnedUnits, hppUnits: orderedUnits - restocked }
}

export function analyze(store: Store, range: Range = {}, sharedExpenses: Expense[] = []) {
  const warnings = new Set<string>()
  const incomplete = new Set<string>()
  const markIncomplete = (message: string) => { incomplete.add(message); warnings.add(message) }
  const scope = (date: string) => (!range.from || date >= range.from) && (!range.to || date <= range.to)
  const orders = dedupe(store.orders, r => r.lineId ? JSON.stringify([r.order, r.lineId]) : JSON.stringify(r), 'pesanan', warnings)
  const income = dedupe(store.income, r => r.entryId ? JSON.stringify([r.order, r.entryId]) : JSON.stringify(r), 'penghasilan', warnings)
  const ads = dedupe(store.ads, r => r.entryId ? JSON.stringify([r.date, r.entryId]) : JSON.stringify([r.date, identity(r), r.name || '', r.variation || '', r.spend, r.attributed, r.periodEnd, r.directGmv]), 'iklan', warnings)
  const scopedAds = reconcileAdTotals(selectAds(ads, range.from, range.to, markIncomplete), markIncomplete, warnings)
  if (scopedAds.some(ad => ad.spendMissing)) markIncomplete('Sebagian iklan tidak memiliki nilai Biaya. Total mencakup biaya yang tersedia.')
  const adDates = scopedAds.flatMap(ad => [ad.date, ad.periodEnd ?? ad.date]).sort()
  const nativeIncome = income.filter(isShopeeIncome)
  const legacyIncome = income.filter(r => !isShopeeIncome(r))
  const nativeOrders = nativeIncome.filter(row => row.shopee.level === 'Order')
  const nativeByOrder = groupBy(nativeOrders, r => r.order)
  const nativeSku = nativeIncome.filter(row => row.shopee.level === 'Sku')
  const skuByOrder = groupBy(nativeSku, r => r.order)
  const legacyOutsideNative = legacyIncome.filter(row => !nativeByOrder.has(row.order))
  const incomeByOrder = groupBy(legacyOutsideNative, r => r.order)
  const ordersById = groupBy(orders, r => r.order)
  const products = new Map<string, Totals & Product & { key: string; cost?: number; attributedKnown?: boolean; feesIncomplete?: boolean; actualUnits: number; estimatedUnits: number; unitIncomplete?: boolean; costIncomplete?: boolean; attributionIncomplete?: boolean }>()
  const daily = new Map<string, Totals>()
  const getDay = (date: string) => {
    const day = daily.get(date) ?? zero()
    daily.set(date, day)
    return day
  }
  const unmatched: string[] = []
  const activeOrders = new Set<string>()
  let deductedAds = 0
  const eligible = legacyOutsideNative.filter(r => scope(r.date))
  const coverage = [orders, income, ads].filter(rows => rows.length).map(rows => {
    const dates = rows.flatMap(r => [r.date, 'periodEnd' in r ? r.periodEnd ?? r.date : r.date]).sort()
    return `${dates[0]}–${dates.at(-1)}`
  })
  if (new Set(coverage).size > 1) warnings.add('Cakupan tanggal laporan berbeda. Periksa periode pesanan, pencairan dan iklan.')
  if (!scopedAds.length) markIncomplete('Laporan iklan untuk periode ini belum tersedia. Saldo otomatis yang memenuhi kebijakan sumber tetap ditampilkan jika ada.')
  if (range.basis === 'settlement' && orders.length) warnings.add('Basis pencairan membukukan omzet dan HPP pada pencairan pertama. Iklan dan biaya operasional mengikuti tanggal masing-masing.')
  const addProduct = (key: string, product: Product, totals: Totals, cost?: number) => {
    const row = products.get(key) ?? { ...zero(), ...product, key, cost, actualUnits: 0, estimatedUnits: 0 }
    add(row, totals)
    products.set(key, row)
    return row
  }
  const onSettlement = range.basis === 'settlement'
  const ledger = nativeOrders.filter(row => scope(reportDate(row, onSettlement)))
  const skuForScope = nativeSku.filter(row => scope(reportDate(row, onSettlement)))
  const nativeBalance = Math.abs(adsBalanceOf(ledger))
  const shopeeTotals = {
    orderRows: ledger.length, skuRows: skuForScope.length, gross: grossOf(ledger), payout: payoutOf(ledger),
    refund: Math.abs(ledger.reduce((sum, row) => sum + (row.refund ?? 0), 0)), autoAds: nativeBalance,
  }
  const creditBalance = scopedAds.some(row => !row.spendMissing)
  if (ledger.length && !creditBalance) markIncomplete('Dana cair sudah memuat potongan saldo otomatis. Biaya iklan aktual belum dapat dipastikan.')
  if (nativeSku.some(row => !nativeByOrder.has(row.order) && scope(reportDate(row, onSettlement)))) {
    markIncomplete('Baris Sku tanpa baris Order tidak dapat dimasukkan dalam total keuangan.')
  }
  if (nativeOrders.length && !orders.length) markIncomplete('Laporan Pesanan belum tersedia atau kosong. Kuantitas aktual dan HPP belum dapat dipastikan.')
  const fallbackShares = allocate(nativeBalance, ledger.map(row => Math.abs(row.autoAds ?? 0)))
  const fallbackAds = new Map(ledger.map((row, i) => [row, fallbackShares[i]]))
  const credits = adsBalanceOf(ledger) >= 0 ? 1 : -1
  const saleDates = new Set<string>()
  let actualUnits = 0
  let estimatedUnits = 0
  let unknownUnits = false
  const feeBreakdown = new Map<string, number>()
  let sellerDiscount = 0
  let sellerDiscountKnown = false
  const incomeDates = new Set(ledger.map(row => row.date))
  for (const row of ledger) {
    for (const [key, value] of Object.entries(row.shopee.components)) {
      const name = key.replace(/^\d+ · /, '')
      feeBreakdown.set(name, (feeBreakdown.get(name) ?? 0) + value)
      if (feeCategory(name) === 'Diskon seller') { sellerDiscount -= value; sellerDiscountKnown = true }
    }
    for (const [name, value] of [['Jumlah Pengembalian Dana ke Pembeli', row.refund], ['Biaya Isi Saldo Otomatis (dari Penghasilan)', row.autoAds]] as const) {
      if (value !== undefined && !Object.keys(row.shopee.components).some(key => key.endsWith(` · ${name}`))) {
        feeBreakdown.set(name, (feeBreakdown.get(name) ?? 0) + value)
      if (feeCategory(name) === 'Diskon seller') { sellerDiscount -= value; sellerDiscountKnown = true }
      }
    }
  }
  let nativeHppEstimated = false
  let estimatedProductAllocation = false
  let orderSkuCompared = 0
  let missingSkuGroups = 0
  let orderGrossCompared = 0, orderPayoutCompared = 0, orderRefundCompared = 0, orderBalanceCompared = 0
  const orderSkuChecks = { groups: 0, grossDifference: 0, payoutDifference: 0, refundDifference: 0, autoAdsDifference: 0 }
  const skuMismatch = { grossDifference: 0, payoutDifference: 0, refundDifference: 0, autoAdsDifference: 0 }
  for (const [id, orderRows] of nativeByOrder) {
    const included = orderRows.filter(row => scope(reportDate(row, onSettlement)))
    if (!included.length) continue
    const firstDate = orderRows.map(row => reportDate(row, onSettlement)).sort()[0]
    const sku = skuByOrder.get(id) ?? []
    const actual = (ordersById.get(id) ?? []).filter(row => !/batal|cancel/i.test(row.status ?? ''))
    const firstSkuByLine = new Map<string, typeof sku[number]>()
    const skuOccurrences = new Map<string, number>()
    for (const row of [...sku].sort((a, b) => a.date.localeCompare(b.date))) {
      const item = row.shopee
      const productKey = item.lineId ?? JSON.stringify([identity(item), item.variation, item.name])
      const dateKey = JSON.stringify([row.date, productKey])
      const occurrence = (skuOccurrences.get(dateKey) ?? 0) + 1
      skuOccurrences.set(dateKey, occurrence)
      const key = JSON.stringify([productKey, occurrence])
      if (!firstSkuByLine.has(key)) firstSkuByLine.set(key, row)
    }
    const unitSku = [...firstSkuByLine.values()]
    const actualMatches = matchOrderLines(unitSku, actual)
    const unitLines = new Map(unitSku.map((row, index) => [row, actualMatches[index]]))
    const restockUnknown = actual.some(line => (line.returned ?? 0) > 0 && line.restocked === undefined)
    if (restockUnknown) markIncomplete('Status masuk kembali ke stok belum tersedia. HPP tetap dibebankan untuk unit retur terkait.')
    const hasRefund = included.some(row => Boolean(row.refund))
    const missingReturns = actual.some(line => line.returned === undefined && (hasRefund ||
      line.returnStatus && !/^(tidak ada|none|no return|-)$/i.test(line.returnStatus.trim())))
    if (unitSku.length && actual.some(line => !actualMatches.some(matched => matched.includes(line)))) {
      markIncomplete('Sebagian baris Pesanan tidak dapat dipasangkan secara unik dengan Sku Penghasilan.')
    }
    if (missingReturns) {
      markIncomplete('Pesanan dengan status pengembalian belum memiliki jumlah retur. HPP yang memakai jumlah awal masih estimasi.')
      nativeHppEstimated = true
    }
    for (const [day, dayOrders] of groupBy(included, row => reportDate(row, onSettlement))) {
      saleDates.add(day)
      activeOrders.add(id)
      const details = sku.filter(row => reportDate(row, onSettlement) === day)
      const lines = details.length ? details.map(row => {
        const bookUnits = unitLines.has(row)
        const matched = unitLines.get(row) ?? []
        const line = matched.length === 1 ? matched[0] : undefined
        const product = { productId: row.shopee.productId ?? line?.productId, name: row.shopee.name ?? line?.name,
          sku: row.shopee.sku ?? line?.sku, variationId: row.shopee.variationId ?? line?.variationId, variation: row.shopee.variation ?? line?.variation }
        const quantity = orderUnits(matched)
        return { product, quantity, bookUnits, refund: row.refund ?? 0,
          estimate: !quantity && store.shopee?.estimateUnits, gross: row.shopee.gross, payout: row.shopee.payout, autoAds: row.autoAds ?? 0 }
      }) : (actual.length ? actual : [undefined]).map(row => ({
        product: { productId: row?.productId, sku: row?.sku, variationId: row?.variationId, name: row?.name ?? 'Produk tanpa rincian Sku', variation: row?.variation },
        quantity: row ? orderUnits([row]) : undefined, bookUnits: !unitSku.length && day === firstDate,
        refund: 0, estimate: false, gross: row?.revenue ?? 0, payout: 0, autoAds: 0,
      }))
      const gross = grossOf(dayOrders)
      const payout = payoutOf(dayOrders)
      const balance = credits * adsBalanceOf(dayOrders)
      const signedRefund = dayOrders.reduce((sum, row) => sum + (row.refund ?? 0), 0)
      const orderRefund = Math.abs(signedRefund)
      const refundDetails = lines.map(line => (signedRefund > 0 ? 1 : -1) * line.refund)
      if (details.length) {
        orderSkuCompared++
        orderGrossCompared += gross
        orderPayoutCompared += payout
        orderRefundCompared += orderRefund
        orderBalanceCompared += balance
        const differences = {
          grossDifference: gross - grossOf(details), payoutDifference: payout - payoutOf(details),
          refundDifference: orderRefund - refundDetails.reduce((sum, amount) => sum + amount, 0),
          autoAdsDifference: balance - credits * adsBalanceOf(details),
        }
        if (Object.values(differences).some(Boolean)) orderSkuChecks.groups++
        for (const key of Object.keys(differences) as (keyof typeof differences)[]) {
          orderSkuChecks[key] += differences[key]
          if (differences[key]) skuMismatch[key]++
        }
      }
      const weights = lines.map(line => Math.max(0, line.gross))
      const split = (value: number, base: number[]) => {
        const remainder = value - base.reduce((sum, n) => sum + n, 0)
        if (remainder && lines.length > 1) {
          estimatedProductAllocation = true
          warnings.add('Selisih Order dan Sku dibagi menurut omzet baris. Rincian produk adalah estimasi.')
        }
        const shares = allocate(remainder, weights)
        return base.map((n, i) => n + shares[i])
      }
      const revenue = split(gross, lines.map(line => line.gross))
      const refunds = split(orderRefund, refundDetails)
      const proceeds = split(payout, lines.map(line => line.payout))
      const topups = split(balance, lines.map(line => credits * line.autoAds))
      // Without an ad export the top-up is already embedded in payout. Show it once as known spend.
      const knownAds = creditBalance ? 0 : dayOrders.reduce((sum, row) => sum + (fallbackAds.get(row) ?? 0), 0)
      const knownShares = allocate(knownAds, weights)
      lines.forEach((line, i) => {
        const row = zero()
        const key = hasIdentity(line.product) ? identity(line.product) : JSON.stringify(['native', id, i])
        const cost = resolveCost(line.product, store.costs)?.cost
        if (line.bookUnits) {
          if (line.estimate) markIncomplete('Satu baris Sku dipakai sebagai satu unit estimasi atas persetujuan pengguna. HPP dan laba masih estimasi.')
          else if (line.quantity === undefined) markIncomplete('Unit Sku belum diketahui. HPP untuk baris terkait belum dihitung.')
          if (line.quantity) Object.assign(row, line.quantity)
          if (line.estimate) { row.units = 1; row.hppUnits = 1 }
          if (line.estimate) estimatedUnits += 1
          else if (line.quantity === undefined) unknownUnits = true
          else actualUnits += line.quantity.units
          if (row.hppUnits && cost === undefined) markIncomplete('Sebagian produk belum memiliki HPP. Laba masih estimasi.')
          nativeHppEstimated ||= Boolean(line.estimate) || line.quantity === undefined || (row.hppUnits > 0 && cost === undefined)
          row.hpp = row.hppUnits * (cost ?? 0)
        }
        row.refund = refunds[i]
        row.embeddedRefund = refunds[i]
        row.revenue = revenue[i]
        row.fees = revenue[i] - proceeds[i] - (creditBalance ? topups[i] : knownShares[i])
        row.ads = knownShares[i]
        const saved = addProduct(key, line.product, row, cost)
        if (line.bookUnits) {
          saved.actualUnits += line.estimate ? 0 : row.units
          saved.estimatedUnits += line.estimate ? row.units : 0
          saved.unitIncomplete ||= (!line.estimate && line.quantity === undefined) || missingReturns
          saved.costIncomplete ||= row.hppUnits > 0 && cost === undefined
        }
        add(getDay(day), row)
      })
      if (!details.length) {
        missingSkuGroups++
        markIncomplete('Sebagian baris Order tidak memiliki rincian Sku pada tanggal yang sama.')
      }
    }
  }
  if (orderSkuChecks.groups) markIncomplete('Sebagian kelompok Order dan Sku memiliki selisih sebelum alokasi.')
  const summaryChecks = (store.shopee?.checks ?? []).flatMap(check => {
    const rows = nativeOrders.filter(row => row.date >= check.periodStart && row.date <= check.periodEnd)
    if (!rows.some(row => scope(reportDate(row, onSettlement)))) return []
    const gross = grossOf(rows)
    const payout = payoutOf(rows)
    const grossDifference = check.gross === undefined ? undefined : gross - check.gross
    const payoutDifference = check.payout === undefined ? undefined : payout - check.payout
    if (grossDifference || payoutDifference) markIncomplete(`Nilai worksheet Summary berbeda dari baris Order untuk ${check.periodStart} s.d. ${check.periodEnd}.`)
    return [{ ...check, gross, payout, grossDifference, payoutDifference }]
  })
  for (const [id, lines] of ordersById) {
    if (nativeByOrder.has(id)) continue
    if (nativeOrders.length && !incomeByOrder.has(id)) {
      if (lines.some(row => scope(row.date) && !/batal|cancel/i.test(row.status ?? ''))) unmatched.push(`Pesanan tanpa baris Order Penghasilan ${id}`)
      continue
    }
    const settlements = (incomeByOrder.get(id) ?? []).sort((a, b) => a.date.localeCompare(b.date))
    const included = range.basis === 'settlement' ? settlements.filter(r => scope(r.date)) : settlements
    const orderDate = lines.reduce((first, line) => line.date < first ? line.date : first, lines[0].date)
    if (lines.some(line => line.date !== orderDate)) warnings.add('Sebagian nomor pesanan memiliki beberapa tanggal. Basis pesanan memakai tanggal paling awal.')
    const date = range.basis === 'settlement' ? settlements[0]?.date : orderDate
    const bookSale = Boolean(date && scope(date))
    const sellable = lines.filter(r => !/batal|cancel/i.test(r.status ?? ''))
    if (range.basis === 'settlement' ? !included.length : !bookSale) {
      if (range.basis === 'settlement' && !settlements.length && sellable.length && scope(orderDate)) unmatched.push(`Pesanan tanpa pencairan ${id}`)
      continue
    }
    if (!included.length && sellable.length) {
      unmatched.push(`Pesanan tanpa pencairan ${id}`)
      markIncomplete('Pesanan tanpa pencairan memakai omzet pesanan, dengan potongan aktual belum tersedia.')
    }
    included.forEach(row => incomeDates.add(row.date))
    if (range.basis !== 'settlement' && included.some(r => !scope(r.date))) warnings.add('Basis pesanan mencakup pencairan di luar filter tanggal pesanan.')
    const retained = sellable.length ? sellable : lines
    const weights = retained.map(r => sellable.length ? Math.max(0, r.revenue) : 0)
    if (retained.length > 1 && included.some(r => r.fees || r.refund)) warnings.add('Potongan dan refund tingkat pesanan dibagi ke produk berdasarkan subtotal. Pembagian per produk adalah estimasi.')
    const allocations = included.map(r => ({
      row: r, fees: allocate(r.fees, weights), refund: allocate(r.refund ?? 0, weights),
    }))
    if (bookSale && sellable.length) {
      activeOrders.add(id)
      if (date) saleDates.add(date)
      if (date && adDates.length && (date < adDates[0] || date > adDates.at(-1)!)) markIncomplete('Cakupan tanggal iklan tidak mencakup seluruh tanggal penjualan pada basis yang dipilih.')
    }
    retained.forEach((line, index) => {
      const knownProduct = hasIdentity(line)
      const key = knownProduct ? identity(line) : JSON.stringify([id, index, 'unknown'])
      const product: Product = { productId: line.productId, sku: line.sku, variationId: line.variationId, name: line.name, variation: line.variation }
      const cost = resolveCost(product, store.costs)?.cost
      if (!knownProduct) warnings.add('Sebagian produk tidak memiliki Product ID, SKU, atau Variation ID.')
      if (sellable.length && bookSale) {
        const row = zero()
        row.revenue = line.revenue
        if (line.quantity === undefined) markIncomplete('Unit tidak tersedia pada sebagian baris. Unit dan HPP untuk baris tersebut tidak dihitung.')
        const hasRefund = allocations.some(a => a.refund[index] > 0)
        const markedReturn = /retur|refund|pengembalian/i.test(line.status ?? '') || (line.returned ?? 0) > 0
        if ((markedReturn || hasRefund) && line.returned === undefined) markIncomplete('Unit retur tidak diketahui. HPP menggunakan unit awal pada baris terkait.')
        const missingRefund = markedReturn && !included.some(r => r.refund !== undefined)
        if (missingRefund) markIncomplete('Nominal refund untuk pesanan retur belum tersedia di laporan Penghasilan.')
        Object.assign(row, orderUnits([line]))
        if ((line.returned ?? 0) > 0 && line.restocked === undefined) {
          markIncomplete('Status masuk kembali ke stok belum tersedia. HPP tetap dibebankan untuk unit retur terkait.')
        }
        if (line.quantity === undefined) unknownUnits = true
        else actualUnits += row.units
        if (row.hppUnits && cost === undefined) markIncomplete('Sebagian produk belum memiliki HPP. Laba masih estimasi.')
        row.hpp = row.hppUnits * (cost ?? 0)
        const saved = addProduct(key, product, row, cost)
        saved.actualUnits += row.units
        saved.feesIncomplete ||= missingRefund
        saved.unitIncomplete ||= line.quantity === undefined || ((hasRefund || markedReturn) && line.returned === undefined)
        saved.costIncomplete ||= row.hppUnits > 0 && cost === undefined
        add(getDay(date!), row)
      }
      if (bookSale && sellable.length && !included.length) {
        const row = products.get(key)
        if (row) row.feesIncomplete = true
      }
      for (const a of allocations) {
        const row = zero()
        row.fees = a.fees[index]
        row.refund = a.refund[index]
        row.revenue = -row.refund
        addProduct(key, product, row, cost)
        add(getDay(range.basis === 'settlement' ? a.row.date : date!), row)
      }
    })
    if (!ads.length) for (const row of included) {
      const amount = row.autoAds ?? 0
      deductedAds += amount
      getDay(range.basis === 'settlement' ? row.date : date!).ads += amount
    }
  }
  for (const row of eligible.filter(r => !ordersById.has(r.order))) {
    incomeDates.add(row.date)
    unmatched.push(`Penghasilan tanpa pesanan ${row.order}`)
    const values = zero()
    values.fees = row.fees
    values.refund = row.refund ?? 0
    values.revenue = -values.refund
    addProduct('unmatched-income', { name: 'Penghasilan tanpa pesanan' }, values)
    add(getDay(row.date), values)
    if (!ads.length) {
      deductedAds += row.autoAds ?? 0
      getDay(row.date).ads += row.autoAds ?? 0
    }
  }
  if (unmatched.length) markIncomplete('Ada pesanan atau penghasilan yang belum dapat dicocokkan.')
  if (ads.length && legacyOutsideNative.some(r => r.autoAds)) warnings.add('Laporan iklan menjadi sumber biaya iklan. Saldo iklan otomatis dari Penghasilan dikeluarkan, termasuk jika cakupan iklan belum lengkap.')
  let shared = deductedAds
  let attributedKnown = false
  let missingAttribution = false
  const aggregateAds = [...groupBy(scopedAds.filter(row => row.periodEnd), row => JSON.stringify([row.date, row.periodEnd])).values()]
    .map(rows => ({ from: rows[0].date, to: rows[0].periodEnd!, spend: rows.reduce((sum, row) => sum + row.spend, 0),
      incomplete: rows.some(row => row.spendMissing) }))
  const incompleteDailyAds = [...new Set(scopedAds.filter(row => !row.periodEnd && row.spendMissing).map(row => row.date))]
  const hasAggregateAds = aggregateAds.length > 0
  if (hasAggregateAds) warnings.add('CSV iklan berisi total periode. Grafik hanya memasukkan biaya agregat ke dalam satu titik jika periode iklan seluruhnya muat pada titik tersebut.')
  const salesProducts = [...products.values()].filter(hasIdentity)
  const salesKeys = new Set(salesProducts.map(row => row.key))
  const adRowsByProduct = new Map<string, Ad[]>()
  const manualMappings = new Set<string>()
  const mappingOptions = new Map<string, { key: string; label: string; spend: number; target?: string }>()
  const salesByKey = new Map(salesProducts.map(p => [p.key, p]))
  const recordAd = (key: string, ad: Ad) => {
    const rows = adRowsByProduct.get(key)
    if (rows) rows.push(ad)
    else adRowsByProduct.set(key, [ad])
  }
  for (const ad of scopedAds) {
    const candidates = salesProducts.filter(p => matches(ad, p))
    const exact = candidates.find(p => p.key === identity(ad))
    const automatic = exact ?? (candidates.length === 1 ? candidates[0] : undefined)
    const alias = adMappingKey(ad)
    const target = store.adMappings?.[alias]
    const mappable = Boolean(target) || !automatic && (hasIdentity(ad) || Boolean(ad.name && !/^(?:total|grand total|jumlah keseluruhan)\b/i.test(ad.name)))
    const product = target ? salesByKey.get(target) : automatic
    if (mappable) {
      const label = [ad.name, ad.productId, ad.sku, ad.variationId].filter(Boolean).join(' · ')
      mappingOptions.set(alias, { key: alias, label, spend: (mappingOptions.get(alias)?.spend ?? 0) + ad.spend, target })
      if (product) manualMappings.add(product.key)
    }
    const row = zero()
    row.ads = ad.spend
    row.attributed = ad.attributed ?? 0
    attributedKnown ||= ad.attributed !== undefined
    missingAttribution ||= ad.attributed === undefined
    if (!ad.periodEnd) add(getDay(ad.date), row)
    if (product || hasIdentity(ad) || mappable && Boolean(ad.adType || ad.periodEnd && ad.adMetrics)) {
      row.directAds = product ? ad.spend : 0
      const key = product?.key ?? `ad:${alias}`
      recordAd(key, ad)
      const { productId, sku, variationId, name, variation } = ad
      addProduct(key, { productId, sku, variationId, name, variation }, row)
      const adProduct = products.get(key)!
      if (ad.attributed !== undefined) adProduct.attributedKnown = true
      adProduct.attributionIncomplete ||= Boolean(ad.spendMissing || (ad.spend > 0 && ad.attributed === undefined))
      if (!product) {
        unmatched.push(`Iklan tanpa produk penjualan ${ad.productId || ad.sku || ad.variationId || ad.name}`)
        warnings.add('Sebagian iklan tidak dapat dicocokkan ke produk penjualan.')
      }
    } else {
      shared += ad.spend
      recordAd('shared-ads', ad)
      addProduct('shared-ads', { name: 'Iklan tingkat toko' }, { ...zero(), attributed: row.attributed })
      if (ad.attributed !== undefined) products.get('shared-ads')!.attributedKnown = true
    }
  }
  if (missingAttribution) warnings.add('Sebagian biaya iklan tidak memiliki pendapatan teratribusi. ROAS agregat disembunyikan sampai omzet teratribusi lengkap.')
  if (shared) {
    const recipients = salesProducts.filter(p => p.revenue > 0)
    if (recipients.length) {
      const amounts = allocate(shared, recipients.map(p => p.revenue))
      recipients.forEach((p, i) => { p.ads += amounts[i]; p.estimatedAds += amounts[i] })
      warnings.add('Biaya iklan tanpa produk dialokasikan berdasarkan omzet bersih. Nilai per produk adalah estimasi.')
    } else {
      addProduct('shared-ads', { name: 'Iklan tingkat toko' }, { ...zero(), ads: shared })
    }
  }
  const transactionDates = [...saleDates].sort()
  const importedIncome = store.reportImports?.income?.filter(entry => entry.from && entry.to &&
    (!range.from || entry.to >= range.from) && (!range.to || entry.from <= range.to)) ?? []
  const observedIncome = [...incomeDates].sort()
  const importedStart = importedIncome.map(entry => entry.from!).sort()[0]
  const importedEnd = importedIncome.map(entry => entry.to!).sort().at(-1)
  const incomeStart = importedStart && range.from && importedStart < range.from ? range.from : importedStart ?? observedIncome[0]
  const incomeEnd = importedEnd && range.to && importedEnd > range.to ? range.to : importedEnd ?? observedIncome.at(-1)
  const dailyAdDates = new Set(scopedAds.filter(ad => !ad.periodEnd).map(ad => ad.date))
  const adPeriods = [...new Map(scopedAds.filter(ad => ad.periodEnd)
    .map(ad => [JSON.stringify([ad.date, ad.periodEnd]), ad])).values()]
  const comparablePeriods = Boolean(transactionDates.length && adDates.length &&
    incomeStart === adDates[0] && incomeEnd === adDates.at(-1) &&
    transactionDates.every(date => dailyAdDates.has(date) || adPeriods.some(ad => ad.date <= date && date <= ad.periodEnd!)))
  if (transactionDates.length && adDates.length && !comparablePeriods) {
    markIncomplete('Cakupan Penghasilan, penjualan, dan iklan berbeda. ROAS toko adalah estimasi lintas periode.')
  }
  const totals = zero()
  for (const p of products.values()) add(totals, p)
  const balanceRows = (store.adBalances ?? []).filter(row => scope(row.date) || (!range.from && !range.to))
  const balanceReconciliation = adBalanceReconciliation(balanceRows)
  const balancePaidSpend = balanceReconciliation.spend
  const paidAdSpend = balancePaidSpend > 0 ? balancePaidSpend : reportedAdSpendFallback(scopedAds)
  const adTax = adVatTotals(paidAdSpend, store.adTax)
  if (nativeOrders.length) totals.ads = adTax.total
  const storeAdSpendComplete = paidAdSpend > 0 && (balancePaidSpend > 0 ||
    (comparablePeriods && scopedAds.some(ad => !ad.spendMissing)))
  const expenses = [...store.expenses, ...sharedExpenses].filter(r => scope(r.date))
  const { operating: expense, operatingKnown: expenseKnownByRows, nonOperating, tax } = expenseTotals(expenses)
  const confirmedPeriod = (store.operatingExpenseConfirmedPeriods ?? []).some(period =>
    (!range.from || period.to >= range.from) && (!range.to || period.from <= range.to) &&
    (!range.from || period.from <= range.from) && (!range.to || period.to >= range.to))
  const expenseKnown = expenseKnownByRows || confirmedPeriod
  const operatingExpenseKnown = expenseKnown
  if (!operatingExpenseKnown) markIncomplete('Biaya operasional periode ini belum dikonfirmasi. Tambahkan biaya atau konfirmasi Rp0 untuk periode ini.')
  const hasSalesData = activeOrders.size > 0 || totals.revenue !== 0 || totals.fees !== 0
  for (const note of store.shopee?.importNotes ?? []) {
    if (note.includes('Adjustment')) markIncomplete(note)
    else warnings.add(note)
  }
  const adjustments = adjustmentTotals(store, nativeIncome, scope)
  const supportingChecks = (store.shopee?.supportingChecks ?? []).filter(check =>
    check.periodStart && check.periodEnd ? (!range.from || check.periodEnd >= range.from) && (!range.to || check.periodStart <= range.to)
      : !range.from && !range.to)
  const completeSummaryChecks = summaryChecks.filter(check => check.grossDifference !== undefined && check.payoutDifference !== undefined)
  if (ledger.some(row => !completeSummaryChecks.some(check => row.date >= check.periodStart && row.date <= check.periodEnd))) {
    markIncomplete('Omzet dan dana cair belum sepenuhnya dapat diperiksa terhadap worksheet Summary.')
  }
  if (ledger.length && !adjustments.adjustmentKnown) markIncomplete('Belum ada nominal Adjustment yang dapat diverifikasi untuk periode ini.')
  if (adjustments.pendingAdjustment) markIncomplete('Adjustment yang belum dikonfirmasi ditampilkan terpisah dari laba bersih.')
  if (adjustments.possibleOverlap) warnings.add('Adjustment yang terkait nomor pesanan atau pengajuan Penghasilan dikeluarkan dari laba untuk menghindari hitung ganda.')
  const stage6Profit = nativeOrders.length
    ? shopeeTotals.payout + (nativeBalance > 0 ? nativeBalance : 0) - totals.hpp - adTax.total
    : null
  const storeMetrics = stage6Profit === null ? metrics(totals) : {
    ...metrics(totals),
    profit: stage6Profit,
  }
  const expenseWeights = salesProducts.map(p => Math.max(0, p.revenue))
  const expenseShares = expenseWeights.some(Boolean) ? allocate(expense, expenseWeights) : []
  const expenseAllocation = new Map(salesProducts.map((p, i) => [p.key, expenseShares[i] ?? 0]))
  const adScopeComplete = comparablePeriods && scopedAds.every(ad => !ad.spendMissing) &&
    ![...incomplete].some(note => /filter memotong|tumpang tindih|total iklan|biaya detail/i.test(note))
  const unmappedAds = [...products.values()].some(p => p.key.startsWith('ad:') && p.ads > 0)
  if (unmappedAds) markIncomplete('Ada biaya iklan yang belum dapat direkonsiliasi ke produk. Total biaya tetap tercakup.')
  const productResults = [...products.values()].map(p => {
    const isProduct = salesKeys.has(p.key)
    const dataIncomplete = !isProduct || Boolean(p.unitIncomplete || p.costIncomplete || p.feesIncomplete) || p.cost === undefined || p.units === 0
    const financial = metrics(p)
    const source = resolveCost(p, store.costs)
    const performance = adPerformance(adRowsByProduct.get(p.key) ?? [])
    const allocatedExpense = expenseAllocation.get(p.key) ?? 0
    const uncertainCosts = Boolean(p.estimatedUnits || p.estimatedAds || estimatedProductAllocation)
    const estimated = !adScopeComplete || unmappedAds || uncertainCosts || Boolean(allocatedExpense && salesProducts.length > 1) || manualMappings.has(p.key)
    const targetMetrics = evaluateAds({ ...p, expense: allocatedExpense, conversions: performance.conversions,
      dataIncomplete, comparablePeriods: adScopeComplete && !unmappedAds,
      target: store.targetProfitPerUnit, estimated: uncertainCosts })
    return {
      ...p, ...financial, isProduct, dataIncomplete, costKey: source ? identity(source) : undefined,
      performance, estimated, allocatedExpense, ...targetMetrics, adRoas: performance.adRoas,
      feeRate: divide(p.fees - p.embeddedRefund, p.revenue),
      platformFees: p.fees - p.embeddedRefund,
      blendedRoas: adScopeComplete && isProduct ? financial.roas : null,
    }
  })
  const cents = (value: number) => Math.round(value * 100) / 100
  const productProfit = cents(productResults.filter(p => p.isProduct).reduce((sum, p) => sum + p.profit, 0))
  const unallocated = productResults.filter(p => !p.isProduct)
  const unallocatedAds = cents(unallocated.reduce((sum, p) => sum + p.ads, 0))
  const otherUnallocated = cents(unallocated.reduce((sum, p) => sum + p.revenue - p.fees - p.hpp, 0))
  const difference = cents(storeMetrics.profit - productProfit + unallocatedAds - otherUnallocated)
  if (difference !== 0) markIncomplete('Keuntungan produk dan nilai belum teralokasi tidak merekonsiliasi dengan total toko.')
  const operatingProfit = storeMetrics.profit + adjustments.appliedAdjustment - expense
  const net = operatingProfit - nonOperating - tax
  const roasStatus: ResultStatus = storeMetrics.roas === null || !hasSalesData ? 'unavailable'
    : storeAdSpendComplete ? 'complete' : 'estimated'
  const reportedAdSpend = scopedAds.reduce((sum, row) => sum + row.spend, 0)
  const directGmvKnown = scopedAds.some(row => row.directGmv !== undefined)
  const adDirectGmv = scopedAds.reduce((sum, row) => sum + (row.directGmv ?? 0), 0)
  const adSummary = adPerformance(scopedAds)
  const reportedAdRoas = adSummary.adRoas
  const reportedDirectRoas = adSummary.directRoas
  const netStatus: ResultStatus = !hasSalesData ? 'unavailable' : incomplete.size ? 'estimated' : 'complete'
  const unitsKnown = !unknownUnits && totals.units > 0
  const salesKnown = activeOrders.size > 0
  const salesRows = [...products.values()].filter(p => p.units > 0 || p.revenue !== 0)
  const feesKnown = (ledger.length > 0 || incomeDates.size > 0) && !salesRows.some(p => p.feesIncomplete)
  const hppKnown = !unknownUnits && (totals.orderedUnits > 0 || totals.hppUnits > 0) && !salesRows.some(p => p.costIncomplete)
  const adsKnown = scopedAds.some(ad => !ad.spendMissing) || totals.ads !== 0
  const profitability = profitPlanning({
    ...totals, expense, salesKnown, unitsKnown, feesKnown, hppKnown, expenseKnown, adsKnown, target: store.targetProfitPerUnit,
  })
  const platformFees = totals.fees - totals.embeddedRefund
  const grossSales = totals.revenue + totals.refund - totals.embeddedRefund
  const netSales = grossSales - totals.refund - sellerDiscount
  const marketplace = platformFees - sellerDiscount
  const grossProfit = netSales - totals.hpp
  const profitLoss = {
    grossSales, sellerDiscount: sellerDiscountKnown ? sellerDiscount : undefined,
    refund: totals.refund, netSales, hpp: hppKnown ? totals.hpp : undefined, grossProfit: hppKnown ? grossProfit : undefined,
    marketplace: feesKnown ? marketplace : undefined, ads: adsKnown ? totals.ads : undefined,
    operatingExpense: expenseKnown ? expense : undefined, adjustments: adjustments.adjustmentKnown && !adjustments.pendingAdjustment ? adjustments.appliedAdjustment : undefined,
    beforeAds: hppKnown && feesKnown ? grossProfit - marketplace : undefined,
    operatingProfit: hppKnown && feesKnown && adsKnown && expenseKnown ? operatingProfit : undefined,
    nonOperating: expenses.some(row => row.classification === 'nonOperating' && !row.tax) ? nonOperating : undefined,
    tax: expenses.some(row => row.classification === 'nonOperating' && row.tax) ? tax : undefined,
    net: hppKnown && feesKnown && adsKnown && expenseKnown ? net : undefined,
  }
  const skuComparison = [
    { label: 'Omzet Order dan Sku', source: orderGrossCompared, difference: orderSkuChecks.grossDifference, groups: skuMismatch.grossDifference },
    { label: 'Dana cair Order dan Sku', source: orderPayoutCompared, difference: orderSkuChecks.payoutDifference, groups: skuMismatch.payoutDifference },
    { label: 'Refund Order dan Sku', source: orderRefundCompared, difference: orderSkuChecks.refundDifference, groups: skuMismatch.refundDifference },
    { label: 'Saldo otomatis Order dan Sku', source: orderBalanceCompared, difference: orderSkuChecks.autoAdsDifference, groups: skuMismatch.autoAdsDifference },
  ].map(({ label, source, difference, groups }) => ({
    label, source: orderSkuCompared ? source : undefined, calculated: orderSkuCompared ? source - difference : undefined,
    difference: orderSkuCompared ? difference : undefined,
    mismatch: Boolean(groups) || (Boolean(missingSkuGroups) && orderSkuCompared > 0),
    note: missingSkuGroups ? `${missingSkuGroups} kelompok Order belum memiliki baris Sku. Perbandingan mencakup kelompok yang tersedia.`
      : groups ? `${groups} kelompok memiliki selisih pada metrik ini sebelum alokasi.` : undefined,
  }))
  return {
    ...totals, ...storeMetrics, net, profitability, expenseKnown, platformFees, feeRate: divide(platformFees, totals.revenue),
    adBalance: balanceReconciliation, adTax: { paidBeforeVat: adTax.beforeVat, vat: adTax.vat, vatKnown: adTax.vatKnown,
      estimated: adTax.estimated, effectiveCost: adTax.total },
    orderSkuChecks, skuComparison, profitLoss, adSummary, adMappings: [...mappingOptions.values()], roasStatus, netStatus, actualUnits, estimatedUnits, unknownUnits,
    summaryChecks, supportingChecks, feeCategories: Object.fromEntries([...feeBreakdown.keys()].map(name => [name, feeCategory(name)])), feeBreakdown: [...feeBreakdown].map(([name, amount]) => ({ name, amount })),
    reconciliation: { productProfit, unallocatedAds, otherUnallocated, difference },
    shopee: nativeOrders.length ? { ...shopeeTotals, hppEstimated: nativeHppEstimated } : undefined, ...adjustments,
    directGmvKnown, reportedAdSpend, adDirectGmv, reportedAdRoas, reportedDirectRoas, adCount: scopedAds.length, hasAggregateAds, netMargin: divide(net, totals.revenue), expense, orders: activeOrders.size, attributedKnown,
    targetProfitPerUnit: store.targetProfitPerUnit, comparablePeriods, aggregateAds, incompleteDailyAds, expenseEntries: expenses,
    costCatalog: costCatalog(store, productResults.filter(p => p.isProduct)),
    products: productResults,
    daily: [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({ date, ...values, ...metrics(values) })),
    warnings: [...warnings], unmatched: [...new Set(unmatched)],
  }
}
