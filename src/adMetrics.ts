const divide = (value: number, denominator: number) => denominator > 0 ? value / denominator : null

export function profitPlanning(input: {
  revenue: number; fees: number; hpp: number; units: number; expense: number; ads: number; target?: number
  salesKnown: boolean; unitsKnown: boolean; feesKnown: boolean; hppKnown: boolean; expenseKnown: boolean; adsKnown: boolean
}) {
  const { revenue, fees, hpp, units, expense, ads, target } = input
  const contribution = input.salesKnown && input.feesKnown && input.hppKnown ? revenue - fees - hpp : null
  const afterAds = contribution !== null && input.adsKnown ? contribution - ads : null
  const netProfit = afterAds !== null && input.expenseKnown ? afterAds - expense : null
  const contributionMargin = contribution === null ? null : divide(contribution, revenue)
  const breakEven = contribution !== null && contribution > 0 && revenue > 0 ? revenue / contribution : null
  const perUnit = (value: number | null) => !input.unitsKnown || value === null ? null : divide(value, units)
  const targetTotal = input.salesKnown && input.unitsKnown && units > 0 && target !== undefined ? target * units : null
  const budget = targetTotal !== null && contribution !== null ? contribution - targetTotal : null
  const maxAdSpend = budget === null ? null : Math.max(0, budget)
  const targetRoas = maxAdSpend !== null && revenue > 0 ? divide(revenue, maxAdSpend) : null
  const targetDeltaTotal = targetTotal !== null && afterAds !== null ? afterAds - targetTotal : null
  const netMargin = netProfit === null ? null : divide(netProfit, revenue)
  return {
    contribution, afterAds, contributionMargin, breakEven, targetRoas, maxAdSpend, maxAdPerUnit: perUnit(maxAdSpend),
    targetFeasible: budget === null ? null : budget > 0, targetTotal, targetDeltaTotal,
    revenuePerUnit: perUnit(input.salesKnown ? revenue : null), feesPerUnit: perUnit(input.feesKnown ? fees : null),
    expensePerUnit: perUnit(input.expenseKnown ? expense : null), hppPerUnit: perUnit(input.hppKnown ? hpp : null),
    adsPerUnit: perUnit(input.adsKnown ? ads : null), afterAdsPerUnit: perUnit(afterAds),
    afterAdsMargin: afterAds === null ? null : divide(afterAds, revenue), netProfit, netMargin, netPerUnit: perUnit(netProfit),
    targetDelta: perUnit(targetDeltaTotal),
  }
}

export function evaluateAds(input: {
  revenue: number; fees: number; hpp: number; units: number; expense: number; ads: number
  attributed: number; directAds: number; conversions?: number
  attributedKnown?: boolean; attributionIncomplete?: boolean
  dataIncomplete: boolean; comparablePeriods: boolean; target?: number; estimated?: boolean
}) {
  const { revenue, units, ads, attributed, directAds } = input
  const valid = !input.dataIncomplete && revenue > 0 && units > 0
  const planning = profitPlanning({
    ...input, salesKnown: valid, unitsKnown: valid, feesKnown: valid, hppKnown: valid, expenseKnown: valid, adsKnown: valid,
  })
  const { contributionMargin, breakEven, targetDeltaTotal, maxAdSpend } = planning
  const contribution = revenue - input.fees - input.hpp
  const afterAds = contribution - ads
  const adRoas = input.attributedKnown && !input.attributionIncomplete ? divide(attributed, directAds) : null
  const attributedProfit = adRoas !== null && contributionMargin !== null && input.comparablePeriods
    ? attributed * contributionMargin - directAds : null
  const adEvaluation = !input.attributedKnown || input.attributionIncomplete ? 'Data belum cukup'
    : !input.comparablePeriods ? 'Perlu evaluasi karena periode berbeda'
      : attributed === 0 ? 'Tidak ada omzet teratribusi'
        : adRoas === null || breakEven === null ? 'Data belum cukup'
          : adRoas < breakEven ? 'Di bawah break-even ROAS' : adRoas > breakEven ? 'Di atas break-even ROAS' : 'Sama dengan break-even ROAS'
  const targetStatus = !valid || !input.comparablePeriods ? 'DATA BELUM LENGKAP'
    : afterAds < 0 ? 'RUGI'
      : targetDeltaTotal === null ? 'DATA BELUM LENGKAP'
        : targetDeltaTotal >= 0 ? 'TARGET TERCAPAI' : 'UNTUNG DI BAWAH TARGET'
  const conversions = input.conversions ?? 0
  let recommendation = 'DATA BELUM MENCUKUPI'
  if (valid && !input.estimated && targetDeltaTotal !== null && attributedProfit !== null && maxAdSpend !== null && conversions >= 5) {
    if (attributedProfit < 0 && afterAds < 0) recommendation = 'PERTIMBANGKAN HENTIKAN IKLAN'
    else if (attributedProfit < 0 || targetDeltaTotal < 0 || ads > maxAdSpend) recommendation = 'EVALUASI DAN KURANGI IKLAN'
    else if (conversions >= 20 && attributedProfit > 0 && ads < maxAdSpend && targetDeltaTotal > 0) recommendation = 'PERTIMBANGKAN NAIKKAN IKLAN'
    else recommendation = 'PERTAHANKAN IKLAN'
  }
  return { ...planning, contribution, afterAds, attributedProfit, adEvaluation, recommendation, targetStatus }
}

const adFields = ['views', 'clicks', 'conversions', 'sold', 'directGmv', 'attributed'] as const
export function adPerformance(rows: import('./model').Ad[]) {
  const values = Object.fromEntries(adFields.map(key => {
    const numbers = rows.map(row => key === 'directGmv' || key === 'attributed' ? row[key] : row.adMetrics?.[key])
    return [key, rows.length && numbers.every(n => n !== undefined) ? numbers.reduce<number>((sum, n) => sum + n!, 0) : undefined]
  })) as Record<typeof adFields[number], number | undefined>
  const spend = rows.length && rows.every(row => !row.spendMissing) ? rows.reduce((sum, row) => sum + row.spend, 0) : undefined
  const ratio = (value?: number, denominator?: number) => value === undefined || denominator === undefined ? null : divide(value, denominator)
  return {
    ...values, spend, ctr: ratio(values.clicks, values.views), cpc: ratio(spend, values.clicks),
    conversionRate: ratio(values.conversions, values.clicks), costPerConversion: ratio(spend, values.conversions),
    adRoas: ratio(values.attributed, spend), directRoas: ratio(values.directGmv, spend),
  }
}
