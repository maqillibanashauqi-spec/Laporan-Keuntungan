export function evaluateAds(input: {
  revenue: number; fees: number; hpp: number; units: number; profit: number; attributed: number; directAds: number
  attributedKnown?: boolean; attributionIncomplete?: boolean; dataIncomplete: boolean; comparablePeriods: boolean; target?: number
}) {
  const { revenue, fees, hpp, units, profit, attributed, directAds, target } = input
  const valid = !input.dataIncomplete && revenue > 0
  const contribution = revenue - fees - hpp
  const contributionMargin = valid ? contribution / revenue : null
  const breakEven = contributionMargin !== null && contributionMargin > 0 ? 1 / contributionMargin : null
  const maxAdSpend = valid && target !== undefined && units > 0 ? Math.max(0, contribution - target * units) : null
  const targetRoas = maxAdSpend !== null && maxAdSpend > 0 ? revenue / maxAdSpend : null
  const adRoas = input.attributedKnown && !input.attributionIncomplete && directAds > 0 ? attributed / directAds : null
  const attributedProfit = adRoas !== null && attributed > 0 && contributionMargin !== null && input.comparablePeriods
    ? attributed * contributionMargin - directAds : null
  const adEvaluation = !input.attributedKnown || input.attributionIncomplete ? 'Data belum cukup'
    : attributed === 0 ? 'Tidak ada omzet teratribusi'
      : !input.comparablePeriods ? 'Perlu evaluasi karena periode berbeda'
        : adRoas === null || breakEven === null ? 'Data belum cukup'
          : adRoas < breakEven ? 'Di bawah break-even ROAS' : adRoas > breakEven ? 'Di atas break-even ROAS' : 'Sama dengan break-even ROAS'
  return {
    contributionMargin, breakEven, targetRoas, maxAdSpend, maxAdPerUnit: maxAdSpend === null ? null : maxAdSpend / units,
    targetDelta: valid && target !== undefined && units > 0 ? profit / units - target : null, attributedProfit, adEvaluation,
  }
}
