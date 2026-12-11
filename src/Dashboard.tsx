import { useState } from 'react'
import { Activity, ArrowDownRight, ArrowUpRight, Banknote, CircleHelp, Megaphone, Package, Receipt, ShoppingBag, TrendingUp, Wallet } from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { analyze } from './engine'
import { salesTrend } from './businessAnalysis'
import { ExpenseChart } from './BusinessViews'
import { money, type Product } from './model'

type Report = ReturnType<typeof analyze>
const percent = (n: number | null) => n === null ? '—' : new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 2 }).format(n)
const ratio = (n: number | null) => n === null ? '—' : `${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}×`
const units = (n: number) => n.toLocaleString('id-ID')
const compact = (n: number) => Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const palette = ['#08795d', '#31a584', '#83cfb6', '#ccdfd9', '#edb678']
const resultStatus = { complete: 'AKTUAL', estimated: 'ESTIMASI', unavailable: 'DATA BELUM LENGKAP' } as const
function storeRoas(report: Report) {
  return `${report.roasStatus === 'unavailable' ? '—' : ratio(report.roas)} · ${resultStatus[report.roasStatus]}${report.roasStatus === 'estimated' && !report.comparablePeriods ? ' lintas periode' : ''}`
}
function reconciliationDetails(report: Report): [string, string][] {
  const r = report.reconciliation
  return [
    ['Keuntungan produk teridentifikasi', money(r.productProfit)],
    ['Biaya iklan belum teralokasi (dikurangkan)', money(r.unallocatedAds)],
    ['Kontribusi lain belum teralokasi (nilai bertanda)', money(r.otherUnallocated)],
    ['Keuntungan penjualan toko sebelum biaya operasional', report.netStatus === 'unavailable' ? '—' : `${money(report.profit)} · ${resultStatus[report.netStatus]}`],
    ['Selisih rekonsiliasi', money(r.difference)],
    ['Adjustment yang masuk perhitungan', adjustmentDisplay(report.adjustmentKnown && !report.pendingAdjustment, report.appliedAdjustment)],
    ['Biaya operasional (dikurangkan)', expenseDisplay(report)],
    [netDisplay(report).label, netDisplay(report).value],
  ]
}
export function netDisplay(r: Report) {
  const available = r.netStatus !== 'unavailable' && r.expenseKnown
  const label = !available ? 'Laba bersih belum dapat ditetapkan'
    : r.netStatus === 'estimated' ? 'Laba bersih (estimasi)' : 'Laba bersih'
  const value = available ? money(r.net) : '—'
  const margin = available ? percent(r.netMargin) : '—'
  return { label, value, margin }
}
export function summary(r: Report): [string, string][] {
  const net = netDisplay(r)
  return [
    [r.shopee ? 'Omzet kotor' : 'Omzet bersih', money(r.revenue)], ['Pesanan', units(r.orders)],
    ['Unit dipesan tercatat (pesanan aktif)', units(r.orderedUnits)], ['Unit dikembalikan tercatat', units(r.returnedUnits)],
    ['Unit penjualan bersih aktual', units(r.actualUnits)], ['Unit penjualan bersih estimasi', units(r.estimatedUnits)],
    ['Unit membebani HPP', `${units(r.hppUnits)}${r.estimatedUnits || r.unknownUnits ? ' · ESTIMASI' : ''}`],
    ['Refund tercatat', money(r.refund)], ['Potongan Shopee di luar refund', money(r.platformFees)],
    ['Persentase potongan Shopee', percent(r.feeRate)],
    ['Penghasilan bersih Shopee (dana cair)', amountOrMissing(r.shopee?.payout)],
    ['Total HPP tercatat', money(r.hpp)], ['Total biaya iklan', money(r.ads)],
    ['Biaya operasional', expenseDisplay(r)],
    ['Kompensasi tercatat', adjustmentDisplay(r.compensationKnown, r.compensation)],
    ['Penyesuaian lainnya tercatat', adjustmentDisplay(r.otherAdjustmentsKnown, r.otherAdjustments)],
    ...profitDetails(r),
    [net.label, net.value], ['Margin bersih', net.margin], ['Status laba bersih', r.expenseKnown ? resultStatus[r.netStatus] : resultStatus.unavailable],
    ...roasDetails(r),
    ...targetDetails(r),
    ...shopeeDetails(r),
    ...reconciliationDetails(r).slice(0, -1),
    ...r.feeBreakdown.map(({ name, amount }): [string, string] => [`Komponen Penghasilan · ${name}`, money(amount)]),
  ]
}
const expenseDisplay = (r: Report) => r.expenseKnown ? money(r.expense) : 'Belum dicatat'
const adjustmentDisplay = (known: boolean, value: number) => known ? money(value) : 'Belum tersedia'
function planningValue(r: Report, value: number | null, format: (n: number) => string = money, usesAds = false) {
  if (value === null) return '—'
  const status = r.netStatus === 'complete' ? 'AKTUAL' : 'ESTIMASI'
  return `${format(value)} · ${status}${usesAds && r.adCount && !r.comparablePeriods ? ' lintas periode' : ''}`
}
function profitDetails(r: Report): [string, string][] {
  const p = r.profitability
  return [
    ['Keuntungan sebelum iklan', planningValue(r, p.contribution)],
    ['Keuntungan setelah iklan', planningValue(r, p.afterAds, money, true)],
    ['Margin keuntungan setelah iklan', planningValue(r, p.afterAdsMargin, percent, true)],
    ['Rata-rata keuntungan setelah iklan per unit', planningValue(r, p.afterAdsPerUnit, money, true)],
  ]
}
function roasDetails(r: Report): [string, string][] {
  return [
    ['ROAS toko', storeRoas(r)], ['ROAS iklan Shopee', ratio(r.reportedAdRoas)],
    ['ROAS langsung Shopee', ratio(r.reportedDirectRoas)], ['Break-even blended ROAS', planningValue(r, r.profitability.breakEven, ratio)],
    ['Target blended ROAS', planningValue(r, r.profitability.targetRoas, ratio)],
  ]
}
function targetDetails(r: Report): [string, string][] {
  const p = r.profitability
  return [
    ['Omzet per unit', planningValue(r, p.revenuePerUnit)],
    ['Potongan Shopee per unit', planningValue(r, p.feesPerUnit === null ? null : r.platformFees / r.units)],
    ['HPP per unit', planningValue(r, p.hppPerUnit)],
    ['Biaya operasional per unit', r.expenseKnown ? planningValue(r, p.expensePerUnit) : 'Belum dicatat'],
    ['Margin kontribusi sebelum iklan', planningValue(r, p.contributionMargin, percent)],
    ['Biaya iklan per unit', planningValue(r, p.adsPerUnit, money, true)],
    ['Target keuntungan total', planningValue(r, p.targetTotal)],
    ['Batas biaya iklan total', planningValue(r, p.maxAdSpend)], ['Batas biaya iklan per unit', planningValue(r, p.maxAdPerUnit)],
    ['Selisih terhadap target total', planningValue(r, p.targetDeltaTotal, money, true)],
    ['Selisih terhadap target per unit', planningValue(r, p.targetDelta, money, true)],
    ['Kelayakan target dari biaya iklan', p.targetFeasible === null ? '—'
      : p.targetFeasible ? 'Tersedia anggaran iklan' : 'Target tidak dapat dicapai melalui pengurangan iklan saja (batas nol atau negatif)'],
  ]
}
function shopeeDetails(report: Report): [string, string][] {
  if (!report.shopee) return []
  return [
    ['Baris Order', units(report.shopee.orderRows)], ['Baris Sku', units(report.shopee.skuRows)],
    ['Dana cair', money(report.shopee.payout)], ['Refund tercatat', money(report.shopee.refund)],
    ['Saldo iklan otomatis', money(report.shopee.autoAds)], ['Omzet teratribusi iklan', money(report.attributed)], ['GMV langsung iklan', amountOrMissing(report.adSummary.directGmv)],
    ['Kompensasi', adjustmentDisplay(report.compensationKnown, report.compensation)], ['Penyesuaian lainnya', adjustmentDisplay(report.otherAdjustmentsKnown, report.otherAdjustments)], ['Total Adjustment', adjustmentDisplay(report.adjustmentKnown, report.adjustment)],
  ]
}
export function Notices({ report }: { report: Report }) {
  return <details className="notice"><summary>Catatan estimasi dan rekonsiliasi · {report.warnings.length} catatan · {report.unmatched.length} belum cocok</summary>
    <h3>Rekonsiliasi keuntungan penjualan</h3>
    <ul>{reconciliationDetails(report).map(([label, value]) => <li key={label}>{label} · {value}</li>)}</ul>
    {report.shopee && <ul>{shopeeDetails(report).map(([label, value]) => <li key={label}>{label} · {value}</li>)}</ul>}
    {report.summaryChecks.length > 0 && <><h3>Rekonsiliasi dengan worksheet Summary</h3><div className="scroll"><table><thead><tr><th>Periode pencairan</th><th>Metrik</th><th>Summary</th><th>Baris Order</th><th>Selisih</th></tr></thead><tbody>
      {report.summaryChecks.flatMap((check, i) => ([
        ['Omzet', check.grossDifference === undefined ? undefined : check.gross - check.grossDifference, check.gross, check.grossDifference],
        ['Dana cair', check.payoutDifference === undefined ? undefined : check.payout - check.payoutDifference, check.payout, check.payoutDifference],
      ] as const).map(([label, recorded, actual, difference]) => <tr key={`${i}-${label}`}><td>{check.periodStart} s.d. {check.periodEnd}</td><td>{label}</td><td>{amountOrMissing(recorded)}</td><td>{money(actual)}</td><td>{amountOrMissing(difference)}</td></tr>))}
    </tbody></table></div></>}
    {report.shopee && <><h3>Pembanding Order dan Sku sebelum alokasi</h3>
      <p>{units(report.orderSkuChecks.groups)} kelompok pesanan dan tanggal berselisih. Selisih bertanda dihitung sebagai Order dikurangi Sku.</p>
      <ul>{([
        ['Omzet', report.orderSkuChecks.grossDifference], ['Dana cair', report.orderSkuChecks.payoutDifference],
        ['Refund', report.orderSkuChecks.refundDifference], ['Saldo iklan otomatis', report.orderSkuChecks.autoAdsDifference],
      ] as const).map(([label, value]) => <li key={label}>{label} · {money(value)}</li>)}</ul></>}
    <h3>Rincian potongan Shopee</h3>
    {report.feeBreakdown.length ? <>
      <p>Nilai bertanda dari baris Order di Penghasilan. Nilai positif dapat berupa subsidi atau pengembalian biaya. Komponen ini sudah tercermin pada rekonsiliasi dana cair.</p>
      <div className="scroll"><table><thead><tr><th>Kategori</th><th>Komponen Penghasilan</th><th>Nilai bertanda</th></tr></thead><tbody>{report.feeBreakdown.map(({ name, amount }) => <tr key={name}><td>{report.feeCategories[name]}</td><td>{name}</td><td>{money(amount)}</td></tr>)}</tbody></table></div>
    </> : <p>Rincian komponen belum tersedia untuk periode ini.</p>}
    <ul>{report.warnings.map(w => <li key={w}>{w}</li>)}</ul>
    {report.unmatched.length > 0 && <ul className="unmatched">{report.unmatched.map(w => <li key={w}>{w}</li>)}</ul>}
  </details>
}
export function Dashboard({ report, onTarget }: { report: Report; onTarget?: (value?: number) => void }) {
  const [trend, setTrend] = useState<'daily' | 'monthly'>('daily')
  const net = netDisplay(report)
  const stats = [
    { name: report.shopee ? 'Omzet kotor' : 'Omzet bersih', value: money(report.revenue), help: report.shopee ? 'Harga Produk pada baris Order' : 'Penjualan setelah refund', icon: Wallet },
    { name: report.netStatus === 'complete' ? 'Keuntungan penjualan' : 'Keuntungan penjualan (sementara)', value: report.netStatus === 'unavailable' ? '—' : money(report.profit), help: 'Setelah potongan, HPP, dan iklan', icon: TrendingUp },
    { name: net.label, value: net.value, help: net.value === '—' ? resultStatus.unavailable : `${resultStatus[report.netStatus]} · Margin ${net.margin}`, icon: Banknote, featured: true },
    { name: 'Total pesanan', value: units(report.orders), help: `${units(report.actualUnits)} unit aktual · ${units(report.estimatedUnits)} estimasi${report.unknownUnits ? ' · unit belum lengkap' : ''}`, icon: ShoppingBag },
    { name: 'Potongan Shopee', value: money(report.platformFees), help: `${percent(report.feeRate)} dari omzet · di luar refund`, icon: Receipt },
    { name: 'Biaya iklan', value: money(report.ads), help: `ROAS toko ${storeRoas(report)}`, icon: Megaphone },
    { name: report.shopee?.hppEstimated ? 'Total HPP (est.)' : 'Total HPP', value: money(report.hpp), help: 'Harga pokok penjualan', icon: Package },
    { name: 'Biaya operasional', value: report.expenseKnown ? money(report.expense) : '—', help: report.expenseKnown ? 'Pengeluaran tercatat' : 'Biaya operasional belum dicatat', icon: Activity },
  ]
  const data = salesTrend(report, trend)
  const distribution = [
    { name: report.netStatus === 'complete' ? 'Keuntungan penjualan' : 'Keuntungan penjualan (sementara)', value: report.profit },
    { name: 'HPP', value: report.hpp },
    { name: 'Potongan Shopee', value: report.fees },
    { name: 'Biaya iklan', value: report.ads },
  ].map((d, index) => ({ ...d, color: palette[index] })).filter(d => d.value > 0)
  const top = [...report.products].filter(p => !p.dataIncomplete && p.profit > 0).sort((a, b) => b.profit - a.profit).slice(0, 5).map(p => ({ name: p.name ?? p.sku ?? p.productId ?? 'Produk', profit: p.profit }))
  return <>
    <div className="kpis">{stats.map(stat => <article className={`card kpi ${stat.featured ? 'featured' : ''}`} key={stat.name}>
      <div><span className="stat-icon"><stat.icon size={17} /></span><span>{stat.name}</span></div><strong>{stat.value}</strong><small>{stat.help}</small>
    </article>)}</div>
    <div className="charts secondary">
      <section className="card panel"><h3>Rincian penjualan</h3><MetricList rows={[
        ['Refund tercatat', money(report.refund)], ['Penghasilan bersih Shopee (dana cair)', amountOrMissing(report.shopee?.payout)],
        ['Kompensasi', adjustmentDisplay(report.compensationKnown, report.compensation)],
        ['Penyesuaian lainnya', adjustmentDisplay(report.otherAdjustmentsKnown, report.otherAdjustments)],
        ...profitDetails(report),
      ]}/></section>
      <section className="card panel"><h3>ROAS penjualan dan iklan</h3><MetricList rows={roasDetails(report)}/>
        <p className="muted">ROAS toko (blended) mencakup seluruh penjualan, termasuk organik. ROAS iklan dan ROAS langsung memakai omzet teratribusi Shopee.</p>
      </section>
    </div>
    <section className="card panel"><div className="panel-heading"><h3>Target keuntungan</h3><TargetField report={report} onTarget={onTarget}/></div>
      <MetricList rows={targetDetails(report)}/>
      <p className="muted">Target dan break-even blended ROAS memakai kontribusi sebelum iklan.
        {!report.expenseKnown && ' Biaya operasional belum dicatat. Estimasi dan anggaran memakai biaya yang tersedia dan dapat berubah setelah biaya ditambahkan.'}
        {Boolean(report.adCount) && !report.comparablePeriods && ' Periode Penghasilan, penjualan, dan iklan berbeda. Perbandingan biaya iklan terhadap penjualan adalah estimasi lintas periode.'}
      </p>
    </section>
    <Notices report={report} />
    <div className="charts">
      <section className="card panel"><div className="panel-heading"><div><h3>Tren penjualan</h3><p>Omzet, keuntungan penjualan sebelum operasional, biaya iklan, dan margin. {report.netStatus === 'estimated' && 'Angka sementara.'} {!report.adCount && report.ads === 0 && 'Biaya iklan belum tersedia.'}</p></div><div className="segmented"><button className={trend === 'daily' ? 'current' : ''} onClick={() => setTrend('daily')}>Harian</button><button className={trend === 'monthly' ? 'current' : ''} onClick={() => setTrend('monthly')}>Bulanan</button></div></div>
        {data.length ? <><div className="chart"><ResponsiveContainer><AreaChart data={data} margin={{ top: 12, right: 10, bottom: 0, left: 5 }}>
          <defs><linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#25ab83" stopOpacity={0.22}/><stop offset="100%" stopColor="#25ab83" stopOpacity={0.01}/></linearGradient></defs>
          <CartesianGrid stroke="#e7eeea" vertical={false} strokeDasharray="4 4" /><XAxis dataKey="date" tickFormatter={d => trend === 'daily' ? d.slice(5).split('-').reverse().join('/') : d} minTickGap={22} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#62766e' }}/><YAxis width={48} tickFormatter={compact} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#62766e' }}/>
          <YAxis yAxisId="margin" orientation="right" width={44} tickFormatter={value => percent(Number(value))} tick={{ fontSize: 11, fill: '#62766e' }}/>
          <Tooltip formatter={(value, name) => name === 'Margin penjualan' ? percent(Number(value)) : money(Number(value))} /><Area type="monotone" name="Omzet" dataKey="revenue" stroke="#08795d" fill="url(#revenue-fill)" strokeWidth={2.4}/><Area type="monotone" name="Keuntungan" dataKey="profit" stroke="#63bea3" fill="transparent" strokeWidth={2}/><Area type="monotone" name="Iklan" dataKey="ads" stroke="#c08745" fill="transparent" strokeWidth={1.6}/>
          <Area yAxisId="margin" type="monotone" name="Margin penjualan" dataKey="margin" stroke="#5671ad" fill="transparent" strokeWidth={2} strokeDasharray="5 4"/>
        </AreaChart></ResponsiveContainer></div><div className="legend horizontal"><span><i style={{ background: '#08795d' }}/>Omzet</span><span><i style={{ background: '#63bea3' }}/>Keuntungan</span><span><i style={{ background: '#c08745' }}/>Biaya iklan</span><span><i style={{ background: '#5671ad' }}/>Margin penjualan</span></div></> : <div className="chart-empty">Impor laporan untuk melihat tren.</div>}
        {report.aggregateAds.length > 0 && <details className="trend-periods"><summary>Biaya iklan agregat per periode</summary>
          <p className="muted">Biaya ditampilkan terpisah bila periode agregat melewati satu titik grafik. Pada titik tersebut, keuntungan dan margin juga dikosongkan.</p>
          <div className="legend">{report.aggregateAds.map(row => <span key={row.from + row.to}>{row.from} – {row.to}<b>{money(row.spend)}{row.incomplete ? ' · sebagian' : ''}</b></span>)}</div>
        </details>}
      </section>
      <section className="card panel"><div className="panel-heading"><div><h3>Distribusi omzet</h3><p>Komponen positif penjualan</p></div></div>
        {distribution.length ? <><div className="donut chart"><ResponsiveContainer><PieChart><Pie data={distribution} dataKey="value" innerRadius="67%" outerRadius="88%" paddingAngle={2} stroke="none">{distribution.map(d => <Cell key={d.name} fill={d.color}/>)}</Pie><Tooltip formatter={value => money(Number(value))}/></PieChart></ResponsiveContainer><div className="donut-label"><small>{report.shopee ? 'OMZET KOTOR' : 'OMZET BERSIH'}</small><b>Rp {compact(report.revenue)}</b></div></div>
        <div className="legend">{distribution.map(d => <span key={d.name}><i style={{ background: d.color }}/>{d.name}<b>{money(d.value)}</b></span>)}</div>{report.profit < 0 && <p className="muted">Rugi penjualan {money(Math.abs(report.profit))}.</p>}</> : <div className="chart-empty">Belum ada data omzet.</div>}
      </section>
    </div>
    <div className="charts secondary"><ExpenseChart expenses={report.expenseEntries}/><section className="card panel"><h3>{report.netStatus === 'complete' ? 'Produk paling menguntungkan' : 'Keuntungan produk sementara'}</h3>{top.length ? <div className="chart"><ResponsiveContainer><BarChart data={top} layout="vertical" margin={{ left: 8, right: 12 }}><XAxis type="number" tickFormatter={compact} tick={{ fontSize: 11 }}/><YAxis type="category" dataKey="name" width={122} tick={{ fontSize: 11 }}/><Tooltip formatter={v => money(Number(v))}/><Bar name="Keuntungan" dataKey="profit" fill="#208e70" radius={[0, 5, 5, 0]} /></BarChart></ResponsiveContainer></div> : <p className="muted">Belum ada produk dengan keuntungan positif.</p>}</section>
    </div>
  </>
}
type ProductRow = Report['products'][number]
const amountOrMissing = (value: number | null | undefined) => value === null || value === undefined ? '—' : money(value)
const wholeAmount = (value: string) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined
const sortModes = {
  profit: ['afterAds', true, 'Keuntungan terbesar'], loss: ['afterAds', false, 'Kerugian terbesar'],
  revenue: ['revenue', true, 'Omzet tertinggi'], sales: ['units', true, 'Unit terjual terbanyak'],
  unitProfit: ['afterAdsPerUnit', true, 'Keuntungan per unit tertinggi'], margin: ['afterAdsMargin', true, 'Margin tertinggi'],
} as const
const countOrMissing = (value?: number) => value === undefined ? '—' : units(value)
const signedAmount = (value: number | null) => <span className={value === null || value === 0 ? undefined : value < 0 ? 'danger' : 'positive'}>{amountOrMissing(value)}</span>
function MetricList({ rows }: { rows: [string, string][] }) {
  return <div className="legend metric-list">{rows.map(([name, value]) => <span key={name}>{name}<b>{value}</b></span>)}</div>
}
function TargetField({ report, onTarget }: { report: Report; onTarget?: (value?: number) => void }) {
  if (!onTarget) return null
  return <label className="check">Target keuntungan per unit (Rp)<input type="number" min="0" step="1" placeholder="Contoh 10000"
    key={report.targetProfitPerUnit} defaultValue={report.targetProfitPerUnit}
    onBlur={e => {
      const value = wholeAmount(e.target.value)
      if (e.target.validity.badInput || (e.target.value && value === undefined)) e.target.value = String(report.targetProfitPerUnit ?? '')
      else if (value !== report.targetProfitPerUnit) onTarget(value)
    }}/></label>
}

export function ProductTable({ report, adsOnly = false, onCosts, onTarget, onMapping }: {
  report: Report; adsOnly?: boolean
  onCosts?: (updates: { product: Product; cost?: number }[]) => void
  onTarget?: (value?: number) => void
  onMapping?: (key: string, product: string) => void
}) {
  const [query, setQuery] = useState('')
  const [hidden, setHidden] = useState<string[]>([])
  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState<string[]>([])
  const [bulk, setBulk] = useState('')
  const [sort, setSort] = useState<{ key: keyof ProductRow; descending: boolean }>({ key: adsOnly ? 'ads' : 'afterAds', descending: true })
  const visible = report.products.filter(p => {
    const matches = [p.name, p.productId, p.sku, p.variation, p.variationId].join(' ').toLowerCase().includes(query.toLowerCase().trim())
    return matches && (!adsOnly || p.performance.spend !== undefined || p.ads !== 0 || p.attributedKnown) &&
      (filter === 'all' || p.targetStatus === filter)
  }).sort((a, b) => {
    const incompleteSort = ['afterAds', 'afterAdsMargin', 'afterAdsPerUnit'].includes(sort.key)
    if (incompleteSort && a.dataIncomplete !== b.dataIncomplete) return Number(a.dataIncomplete) - Number(b.dataIncomplete)
    const left = a[sort.key]
    const right = b[sort.key]
    if (left == null || right == null) return Number(left == null) - Number(right == null)
    return (sort.descending ? -1 : 1) * (typeof left === 'number' && typeof right === 'number' ? left - right : String(left ?? '').localeCompare(String(right ?? ''), 'id'))
  })
  const editable = Boolean(!adsOnly && onCosts)
  const visibleProducts = visible.filter(p => p.isProduct)
  const knownProducts = report.products.filter(p => p.isProduct)
  type Column = [string, string, (p: ProductRow) => React.ReactNode]
  const productStatus: Column = ['targetStatus', 'Status target dan data', p => <span className={p.targetStatus === 'RUGI' ? 'loss badge' : p.targetStatus === 'TARGET TERCAPAI' ? 'badge' : 'neutral badge'}>
    {p.targetStatus === 'RUGI' && <ArrowDownRight size={13}/>}
    {p.targetStatus === 'TARGET TERCAPAI' && <ArrowUpRight size={13}/>}
    {p.targetStatus}{p.afterAdsPerUnit !== null && ` · ${p.estimated || report.netStatus !== 'complete' ? 'ESTIMASI' : 'AKTUAL'}`}
  </span>]
  const planning: Column[] = [
    ['breakEven', 'Break-even blended ROAS', p => ratio(p.breakEven)],
    ['targetRoas', 'Target blended ROAS', p => ratio(p.targetRoas)],
    ['maxAdSpend', 'Batas biaya iklan', p => p.targetFeasible === false ? <span title="Target tidak dapat dicapai melalui pengurangan iklan saja">{money(0)} · Target di luar anggaran</span> : amountOrMissing(p.maxAdSpend)],
  ]
  const common: Column[] = [
    ['name', 'Produk', p => p.isProduct ? p.name ?? p.sku ?? p.productId ?? p.variationId : `${p.name ?? p.sku ?? p.productId ?? 'Tanpa identitas'} (belum teralokasi)`],
    ['productId', 'Product ID', p => p.productId ?? '—'], ['sku', 'SKU / variasi', p => [p.sku, p.variation, p.variationId].filter(Boolean).join(' · ') || '—'],
  ]
  const columns: Column[] = adsOnly ? [
    common[0], ['recommendation', 'Rekomendasi', p => p.recommendation], common[1], common[2],
    ['views', 'Impresi', p => countOrMissing(p.performance.views)], ['clicks', 'Klik', p => countOrMissing(p.performance.clicks)],
    ['ctr', 'CTR', p => percent(p.performance.ctr)], ['cpc', 'CPC', p => amountOrMissing(p.performance.cpc)],
    ['conversions', 'Konversi', p => countOrMissing(p.performance.conversions)], ['conversionRate', 'Rasio konversi', p => percent(p.performance.conversionRate)],
    ['costPerConversion', 'Biaya per konversi', p => amountOrMissing(p.performance.costPerConversion)], ['sold', 'Produk terjual dari iklan', p => countOrMissing(p.performance.sold)],
    ['sourceSpend', 'Biaya laporan iklan', p => amountOrMissing(p.performance.spend)], ['estimatedAds', 'Alokasi biaya (estimasi)', p => money(p.estimatedAds)],
    ['sourceAttributed', 'Omzet teratribusi', p => amountOrMissing(p.performance.attributed)], ['directGmv', 'GMV langsung', p => amountOrMissing(p.performance.directGmv)],
    ['adRoas', 'ROAS iklan Shopee', p => ratio(p.adRoas)], ['directRoas', 'ROAS langsung Shopee', p => ratio(p.performance.directRoas)],
    ['blendedRoas', 'Blended ROAS produk', p => ratio(p.blendedRoas)],
    ...planning,
    ['attributedProfit', 'Estimasi laba teratribusi', p => signedAmount(p.attributedProfit)],
    ['adEvaluation', 'Evaluasi iklan', p => p.adEvaluation],
  ] : [
    common[0], productStatus, ['afterAds', 'Keuntungan setelah iklan', p => signedAmount(p.afterAdsPerUnit === null ? null : p.afterAds)],
    common[1], common[2], ['actualUnits', 'Unit aktual', p => units(p.actualUnits)], ['estimatedUnits', 'Unit estimasi', p => units(p.estimatedUnits)],
    ['revenue', 'Omzet', p => money(p.revenue)], ['fees', 'Potongan Shopee', p => money(p.platformFees)], ['feeRate', 'Persentase potongan', p => percent(p.feeRate)], ['allocatedExpense', 'Operasional dialokasikan', p => p.isProduct && report.expenseKnown ? money(p.allocatedExpense) : '—'], ['ads', 'Iklan', p => `${money(p.ads)}${p.estimatedAds ? ' (est.)' : ''}`],
    ['cost', 'HPP per unit', p => editable && p.isProduct ? <input type="number" min="0" step="1" placeholder="Belum diisi" aria-label={`HPP ${p.name ?? p.productId ?? p.key}`} key={`${p.costKey}-${p.cost}`} defaultValue={p.cost}
      onBlur={e => {
        const cost = wholeAmount(e.target.value)
        if (e.target.validity.badInput || (e.target.value && cost === undefined)) e.target.value = String(p.cost ?? '')
        else if (cost === undefined && p.costKey !== p.key) e.target.value = String(p.cost ?? '')
        else if (cost !== p.cost) onCosts?.([{ product: p, cost }])
      }}/> : amountOrMissing(p.cost)],
    ['hpp', 'Total HPP', p => p.costIncomplete || p.unitIncomplete || p.cost === undefined ? '—' : money(p.hpp)],
    ['contribution', 'Keuntungan sebelum iklan', p => signedAmount(p.dataIncomplete || !report.expenseKnown ? null : p.contribution)],
    ['afterAdsPerUnit', 'Keuntungan per unit', p => signedAmount(p.afterAdsPerUnit)],
    ['afterAdsMargin', 'Margin', p => percent(p.afterAdsMargin)],
    ['blendedRoas', 'Blended ROAS produk', p => ratio(p.blendedRoas)],
    ...planning,
    ['targetDelta', 'Selisih target per unit', p => signedAmount(p.targetDelta)],
  ]
  const displayedColumns = columns.filter(([key]) => !hidden.includes(key))
  const adCards = [
    ['Total biaya iklan', money(report.ads)], ['Omzet teratribusi', amountOrMissing(report.adSummary.attributed)],
    ['ROAS iklan agregat', ratio(report.reportedAdRoas)], ['GMV langsung', amountOrMissing(report.adSummary.directGmv)],
    ['ROAS langsung', ratio(report.reportedDirectRoas)],
    ['Biaya iklan belum teralokasi', money(report.reconciliation.unallocatedAds)],
  ]
  return <>
    {adsOnly && <div className="kpis">{adCards.map(([name, value]) => <article className="card kpi" key={name}><div>{name}</div><strong>{value}</strong></article>)}</div>}
    <section className="card panel">
      <div className="panel-heading"><div><h3>{adsOnly ? 'Performa iklan per produk' : 'Kinerja per produk'}</h3><p>{visible.length} hasil{!adsOnly && ` · ${knownProducts.filter(p => p.cost !== undefined && !p.costIncomplete).length} dari ${knownProducts.length} produk memiliki HPP`}</p></div>
      <div className="actions"><input aria-label="Cari produk" value={query} onChange={e => setQuery(e.target.value)} placeholder="Cari produk, ID, atau SKU…" />
        {!adsOnly && <><select aria-label="Filter produk" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">Semua produk</option>
          {['TARGET TERCAPAI', 'UNTUNG DI BAWAH TARGET', 'RUGI', 'DATA BELUM LENGKAP'].map(status => <option key={status}>{status}</option>)}
        </select>
        <select aria-label="Urutkan produk" defaultValue="profit" onChange={e => { const [key, descending] = sortModes[e.target.value as keyof typeof sortModes]; setSort({ key, descending }) }}>
          {Object.entries(sortModes).map(([id, [, , label]]) => <option key={id} value={id}>{label}</option>)}
        </select></>}
      </div></div>
      <div className="actions"><TargetField report={report} onTarget={onTarget}/>
        {editable && <><input aria-label="HPP massal" placeholder="HPP massal (Rp)" type="number" min="0" step="1" value={bulk} onChange={e => setBulk(e.target.value)}/>
        <button disabled={!selected.length || wholeAmount(bulk) === undefined} onClick={() => {
          const cost = wholeAmount(bulk)
          if (cost === undefined) return
          onCosts?.(knownProducts.filter(p => selected.includes(p.key)).map(product => ({ product, cost })))
          setSelected([]); setBulk('')
        }}>Simpan HPP untuk {selected.length} produk</button></>}
      </div>
      {!adsOnly && <p className="muted">Biaya operasional toko dibagi menurut omzet positif. Laba per produk memakai alokasi ini. Penyesuaian toko tetap ada di Ringkasan.</p>}
      {adsOnly && <p className="muted"><CircleHelp size={14}/> Estimasi laba teratribusi memakai margin kontribusi produk pada periode yang sama dan biaya iklan langsung produk. Rekomendasi memerlukan minimal 5 konversi tercatat. Saran menaikkan iklan memerlukan minimal 20 konversi, laba di atas target, dan sisa anggaran.</p>}
      <details className="column-picker"><summary>Pilih kolom</summary><div className="actions">
        {columns.filter(([key]) => !['name', 'recommendation', 'targetStatus'].includes(key)).map(([key, label]) => <label className="check" key={key}>
          <input type="checkbox" checked={!hidden.includes(key)} onChange={e => setHidden(e.target.checked ? hidden.filter(id => id !== key) : [...hidden, key])}/>{label}
        </label>)}
      </div></details>
      <div className={`scroll analysis-scroll ${editable ? 'with-selection' : ''}`} tabIndex={0} aria-label="Tabel analisis, gulir untuk melihat kolom lainnya"><table><thead><tr>
        {editable && <th><input aria-label="Pilih semua produk" type="checkbox" checked={visibleProducts.length > 0 && visibleProducts.every(p => selected.includes(p.key))}
          onChange={e => setSelected(e.target.checked ? [...new Set([...selected, ...visibleProducts.map(p => p.key)])] : selected.filter(key => !visibleProducts.some(p => p.key === key)))}/></th>}
        {displayedColumns.map(([key, name]) => <th key={key} className={key === 'name' ? 'sticky-product' : undefined}>
          {visible[0] && key in visible[0] ? <button onClick={() => setSort({ key: key as keyof ProductRow, descending: sort.key === key ? !sort.descending : true })}>{name} {sort.key === key && (sort.descending ? '↓' : '↑')}</button> : name}
        </th>)}
        </tr></thead><tbody>
        {visible.map(p => <tr key={p.key}>
          {editable && <td>{p.isProduct && <input type="checkbox" aria-label={`Pilih ${p.name ?? p.key}`} checked={selected.includes(p.key)} onChange={e => setSelected(e.target.checked ? [...selected, p.key] : selected.filter(key => key !== p.key))}/>}</td>}
          {displayedColumns.map(([key,, format]) => <td key={key} className={key === 'name' ? 'sticky-product' : undefined}>
            {key === 'name' ? <span className="product-label" title={String(format(p) ?? '')}>{format(p)}</span> : format(p)}
          </td>)}
        </tr>)}
        {!visible.length && <tr><td colSpan={displayedColumns.length + Number(editable)}>Belum ada data yang sesuai.</td></tr>}
      </tbody></table></div>
    </section>
    {adsOnly && report.adMappings.length > 0 && <section className="card panel">
      <h3>Pemetaan biaya iklan</h3>
      <p className="muted">Pilih produk berdasarkan identitas yang sudah Anda verifikasi. Pemetaan berlaku untuk identitas iklan yang sama di toko ini. Total biaya toko tetap sama.</p>
      <div className="scroll"><table><thead><tr><th>Identitas iklan</th><th>Biaya periode ini</th><th>Produk penjualan</th></tr></thead><tbody>
        {report.adMappings.map(row => <tr key={row.key}><td>{row.label}</td><td>{money(row.spend)}</td><td>
          <select aria-label={`Produk untuk ${row.label}`} value={row.target ?? ''} disabled={!onMapping} onChange={e => onMapping?.(row.key, e.target.value)}>
            <option value="">Tanpa pemetaan manual</option>
            {row.target && !knownProducts.some(p => p.key === row.target) && <option value={row.target}>Produk tersimpan di luar periode ini</option>}
            {knownProducts.map(p => <option key={p.key} value={p.key}>{[p.name, p.productId, p.sku, p.variation, p.variationId].filter(Boolean).join(' · ')}</option>)}
          </select>
        </td></tr>)}
      </tbody></table></div>
    </section>}

  </>
}
