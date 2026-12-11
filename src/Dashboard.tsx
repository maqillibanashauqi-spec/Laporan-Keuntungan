import { useState } from 'react'
import { Activity, ArrowDownRight, ArrowUpRight, Banknote, CircleHelp, Megaphone, Package, Receipt, ShoppingBag, TrendingUp, Wallet } from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { analyze } from './engine'
import { money, type Product } from './model'

type Report = ReturnType<typeof analyze>
const percent = (n: number | null) => n === null ? '—' : new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 1 }).format(n)
const ratio = (n: number | null) => n === null ? '—' : `${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}×`
const units = (n: number) => n.toLocaleString('id-ID')
const compact = (n: number) => Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const palette = ['#08795d', '#31a584', '#83cfb6', '#ccdfd9', '#edb678']
const resultStatus = { complete: 'AKTUAL', estimated: 'ESTIMASI', unavailable: 'DATA BELUM LENGKAP' } as const
function storeRoas(report: Report) {
  return `${report.roasStatus === 'unavailable' ? '—' : ratio(report.roas)} · ${resultStatus[report.roasStatus]}`
}
function reconciliationDetails(report: Report): [string, string][] {
  const r = report.reconciliation
  return [
    ['Keuntungan produk teridentifikasi', money(r.productProfit)],
    ['Biaya iklan belum teralokasi (dikurangkan)', money(r.unallocatedAds)],
    ['Kontribusi lain belum teralokasi (nilai bertanda)', money(r.otherUnallocated)],
    ['Keuntungan penjualan toko', money(report.profit)],
    ['Selisih rekonsiliasi', money(r.difference)],
    ['Adjustment yang masuk laba', money(report.appliedAdjustment)],
    ['Biaya operasional (dikurangkan)', money(report.expense)],
    ['Laba bersih setelah Adjustment dan biaya operasional', netDisplay(report).value],
  ]
}
export function netDisplay(r: Report) {
  const label = r.netStatus === 'estimated' ? 'Laba bersih (estimasi)' : 'Laba bersih'
  const value = r.netStatus === 'unavailable' ? '—' : money(r.net)
  const margin = r.netStatus === 'unavailable' ? '—' : percent(r.netMargin)
  return { label, value, margin }
}
export function summary(r: Report): [string, string][] {
  const net = netDisplay(r)
  return [
    [r.shopee ? 'Omzet kotor' : 'Omzet bersih', money(r.revenue)], ['Pesanan', units(r.orders)], ['Unit', units(r.units)], ['Potongan Shopee', money(r.fees)],
    ['Biaya iklan', money(r.ads)], [r.shopee?.hppEstimated ? 'Total HPP (estimasi)' : 'Total HPP', money(r.hpp)], [r.shopee && r.netStatus === 'estimated' ? 'Keuntungan penjualan (estimasi)' : 'Keuntungan penjualan', money(r.profit)], ['Biaya operasional', money(r.expense)],
    [net.label, net.value], [r.netStatus === 'estimated' ? 'Margin bersih (estimasi)' : 'Margin bersih', net.margin], ['ROAS toko', storeRoas(r)],
    ['ROAS iklan', ratio(r.reportedAdRoas)], ['Break-even ROAS', ratio(r.breakEven)], ['Keuntungan per unit', r.perUnit === null ? '—' : money(r.perUnit)],
    ['Status laba bersih', resultStatus[r.netStatus]],
    ['Unit aktual tercatat', units(r.actualUnits)], ['Unit estimasi', units(r.estimatedUnits)],
    ...shopeeDetails(r),
    ...reconciliationDetails(r),
    ...r.feeBreakdown.map(({ name, amount }): [string, string] => [`Komponen Penghasilan · ${name}`, money(amount)]),
  ]
}
function shopeeDetails(report: Report): [string, string][] {
  if (!report.shopee) return []
  return [
    ['Baris Order', units(report.shopee.orderRows)], ['Baris Sku', units(report.shopee.skuRows)],
    ['Dana cair', money(report.shopee.payout)], ['Refund tercatat', money(report.shopee.refund)],
    ['Saldo iklan otomatis', money(report.shopee.autoAds)], ['Omzet teratribusi iklan', money(report.attributed)], ['GMV langsung iklan', money(report.adDirectGmv)],
    ['Kompensasi', money(report.compensation)], ['Penyesuaian lainnya', money(report.otherAdjustments)], ['Total Adjustment', money(report.adjustment)],
    ['Adjustment dalam laba', money(report.appliedAdjustment)],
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
    <h3>Rincian potongan Shopee</h3>
    {report.feeBreakdown.length ? <>
      <p>Nilai bertanda dari baris Order di Penghasilan. Nilai positif dapat berupa subsidi atau pengembalian biaya. Komponen ini sudah tercermin pada rekonsiliasi dana cair.</p>
      <div className="scroll"><table><thead><tr><th>Kategori</th><th>Komponen Penghasilan</th><th>Nilai bertanda</th></tr></thead><tbody>{report.feeBreakdown.map(({ name, amount }) => <tr key={name}><td>{report.feeCategories[name]}</td><td>{name}</td><td>{money(amount)}</td></tr>)}</tbody></table></div>
    </> : <p>Rincian komponen belum tersedia untuk periode ini.</p>}
    <ul>{report.warnings.map(w => <li key={w}>{w}</li>)}</ul>
    {report.unmatched.length > 0 && <ul className="unmatched">{report.unmatched.map(w => <li key={w}>{w}</li>)}</ul>}
  </details>
}
export function Dashboard({ report }: { report: Report }) {
  const [trend, setTrend] = useState<'daily' | 'monthly'>('daily')
  const net = netDisplay(report)
  const stats = [
    { name: report.shopee ? 'Omzet kotor' : 'Omzet bersih', value: money(report.revenue), help: report.shopee ? 'Harga Produk pada baris Order' : 'Penjualan setelah refund', icon: Wallet },
    { name: report.shopee && report.netStatus === 'estimated' ? 'Keuntungan penjualan (est.)' : 'Keuntungan penjualan', value: money(report.profit), help: 'Setelah potongan, HPP, dan iklan', icon: TrendingUp },
    { name: net.label, value: net.value, help: report.netStatus === 'unavailable' ? resultStatus.unavailable : `${resultStatus[report.netStatus]} · Margin ${net.margin}`, icon: Banknote, featured: true },
    { name: 'Total pesanan', value: units(report.orders), help: `${units(report.actualUnits)} unit aktual · ${units(report.estimatedUnits)} estimasi${report.unknownUnits ? ' · unit belum lengkap' : ''}`, icon: ShoppingBag },
    { name: 'Potongan Shopee', value: money(report.fees), help: 'Dari laporan Penghasilan', icon: Receipt },
    { name: 'Biaya iklan', value: money(report.ads), help: `ROAS toko ${storeRoas(report)}`, icon: Megaphone },
    { name: report.shopee?.hppEstimated ? 'Total HPP (est.)' : 'Total HPP', value: money(report.hpp), help: 'Harga pokok penjualan', icon: Package },
    { name: 'Biaya operasional', value: money(report.expense), help: 'Pengeluaran tercatat', icon: Activity },
  ]
  const months = new Map<string, { date: string; revenue: number; profit: number; ads: number }>()
  for (const day of report.daily) {
    const date = day.date.slice(0, 7)
    const month = months.get(date) ?? { date, revenue: 0, profit: 0, ads: 0 }
    month.revenue += day.revenue
    month.profit += day.profit
    month.ads += day.ads
    months.set(date, month)
  }
  const data = trend === 'daily' ? report.daily : [...months.values()]
  const distribution = [
    { name: 'Keuntungan penjualan', value: report.profit },
    { name: 'HPP', value: report.hpp },
    { name: 'Potongan Shopee', value: report.fees },
    { name: 'Biaya iklan', value: report.ads },
  ].map((d, index) => ({ ...d, color: palette[index] })).filter(d => d.value > 0)
  const top = [...report.products].filter(p => !p.dataIncomplete && p.profit > 0).sort((a, b) => b.profit - a.profit).slice(0, 5).map(p => ({ name: p.name ?? p.sku ?? p.productId ?? 'Produk', profit: p.profit }))
  return <>
    <div className="kpis">{stats.map(stat => <article className={`card kpi ${stat.featured ? 'featured' : ''}`} key={stat.name}>
      <div><span className="stat-icon"><stat.icon size={17} /></span><span>{stat.name}</span></div><strong>{stat.value}</strong><small>{stat.help}</small>
    </article>)}</div>
    <Notices report={report} />
    <div className="charts">
      <section className="card panel"><div className="panel-heading"><div><h3>Tren penjualan</h3><p>{report.hasAggregateAds ? 'Omzet dan keuntungan sebelum biaya iklan agregat' : 'Omzet, keuntungan penjualan, dan biaya iklan'}</p></div><div className="segmented"><button className={trend === 'daily' ? 'current' : ''} onClick={() => setTrend('daily')}>Harian</button><button className={trend === 'monthly' ? 'current' : ''} onClick={() => setTrend('monthly')}>Bulanan</button></div></div>
        {data.length ? <><div className="chart"><ResponsiveContainer><AreaChart data={data} margin={{ top: 12, right: 10, bottom: 0, left: 5 }}>
          <defs><linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#25ab83" stopOpacity={0.22}/><stop offset="100%" stopColor="#25ab83" stopOpacity={0.01}/></linearGradient></defs>
          <CartesianGrid stroke="#e7eeea" vertical={false} strokeDasharray="4 4" /><XAxis dataKey="date" tickFormatter={d => trend === 'daily' ? d.slice(5).split('-').reverse().join('/') : d} minTickGap={22} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#62766e' }}/><YAxis width={48} tickFormatter={compact} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#62766e' }}/>
          <Tooltip formatter={value => money(Number(value))} /><Area type="monotone" name="Omzet" dataKey="revenue" stroke="#08795d" fill="url(#revenue-fill)" strokeWidth={2.4}/><Area type="monotone" name="Keuntungan" dataKey="profit" stroke="#63bea3" fill="transparent" strokeWidth={2}/><Area type="monotone" name="Iklan" dataKey="ads" stroke="#c08745" fill="transparent" strokeWidth={1.6}/>
        </AreaChart></ResponsiveContainer></div><div className="legend horizontal"><span><i style={{ background: '#08795d' }}/>Omzet</span><span><i style={{ background: '#63bea3' }}/>Keuntungan</span><span><i style={{ background: '#c08745' }}/>Biaya iklan</span></div></> : <div className="chart-empty">Impor laporan untuk melihat tren.</div>}
      </section>
      <section className="card panel"><div className="panel-heading"><div><h3>Distribusi omzet</h3><p>Komponen positif penjualan</p></div></div>
        {distribution.length ? <><div className="donut chart"><ResponsiveContainer><PieChart><Pie data={distribution} dataKey="value" innerRadius="67%" outerRadius="88%" paddingAngle={2} stroke="none">{distribution.map(d => <Cell key={d.name} fill={d.color}/>)}</Pie><Tooltip formatter={value => money(Number(value))}/></PieChart></ResponsiveContainer><div className="donut-label"><small>{report.shopee ? 'OMZET KOTOR' : 'OMZET BERSIH'}</small><b>Rp {compact(report.revenue)}</b></div></div>
        <div className="legend">{distribution.map(d => <span key={d.name}><i style={{ background: d.color }}/>{d.name}<b>{money(d.value)}</b></span>)}</div>{report.profit < 0 && <p className="muted">Rugi penjualan {money(Math.abs(report.profit))}.</p>}</> : <div className="chart-empty">Belum ada data omzet.</div>}
      </section>
    </div>
    <div className="charts secondary"><section className="card panel"><h3>Produk paling menguntungkan</h3>{top.length ? <div className="chart"><ResponsiveContainer><BarChart data={top} layout="vertical" margin={{ left: 8, right: 12 }}><XAxis type="number" tickFormatter={compact} tick={{ fontSize: 11 }}/><YAxis type="category" dataKey="name" width={122} tick={{ fontSize: 11 }}/><Tooltip formatter={v => money(Number(v))}/><Bar name="Keuntungan" dataKey="profit" fill="#208e70" radius={[0, 5, 5, 0]} /></BarChart></ResponsiveContainer></div> : <p className="muted">Belum ada produk dengan keuntungan positif.</p>}</section>
    <section className="card panel"><h3>Efisiensi penjualan</h3><div className="legend">{summary(report).slice(9, 14).map(([name, value]) => <span key={name}>{name}<b>{value}</b></span>)}</div></section></div>
  </>
}
type ProductRow = Report['products'][number]
const amountOrMissing = (value: number | null | undefined) => value === null || value === undefined ? '—' : money(value)
const wholeAmount = (value: string) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined
const sortModes = {
  profit: ['profit', true], sales: ['units', true], margin: ['margin', false], ads: ['ads', true],
} as const

export function ProductTable({ report, adsOnly = false, onCosts, onTarget }: {
  report: Report; adsOnly?: boolean
  onCosts?: (updates: { product: Product; cost?: number }[]) => void
  onTarget?: (value?: number) => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState<string[]>([])
  const [bulk, setBulk] = useState('')
  const [sort, setSort] = useState<{ key: keyof ProductRow; descending: boolean }>({ key: adsOnly ? 'ads' : 'profit', descending: true })
  const visible = report.products.filter(p => {
    const matches = [p.name, p.productId, p.sku, p.variation, p.variationId].join(' ').toLowerCase().includes(query.toLowerCase().trim())
    return matches && (!adsOnly || p.ads !== 0 || p.attributedKnown) &&
      (filter === 'all' || (filter === 'negative' && !p.dataIncomplete && p.profit < 0) || (filter === 'missing' && p.isProduct && p.cost === undefined))
  }).sort((a, b) => {
    const incompleteSort = ['profit', 'margin', 'perUnit'].includes(sort.key)
    if (incompleteSort && a.dataIncomplete !== b.dataIncomplete) return Number(a.dataIncomplete) - Number(b.dataIncomplete)
    const left = a[sort.key]
    const right = b[sort.key]
    return (sort.descending ? -1 : 1) * (typeof left === 'number' && typeof right === 'number' ? left - right : String(left ?? '').localeCompare(String(right ?? ''), 'id'))
  })
  const editable = Boolean(!adsOnly && onCosts)
  const visibleProducts = visible.filter(p => p.isProduct)
  const knownProducts = report.products.filter(p => p.isProduct)
  const targetField = onTarget && <label className="check">Target keuntungan per unit (Rp)<input aria-label="Target keuntungan per unit" type="number" min="0" step="1" key={report.targetProfitPerUnit} defaultValue={report.targetProfitPerUnit}
    onBlur={e => {
      const value = wholeAmount(e.target.value)
      if (e.target.validity.badInput || (e.target.value && value === undefined)) e.target.value = String(report.targetProfitPerUnit ?? '')
      else onTarget(value)
    }}/></label>
  type Column = [keyof ProductRow, string, (p: ProductRow) => React.ReactNode]
  const common: Column[] = [
    ['name', 'Produk', p => p.isProduct ? p.name ?? p.sku ?? p.productId : `${p.name ?? p.sku ?? p.productId ?? 'Tanpa identitas'} (belum teralokasi)`],
    ['productId', 'Product ID', p => p.productId ?? '—'], ['sku', 'SKU / variasi', p => [p.sku, p.variation, p.variationId].filter(Boolean).join(' · ') || '—'],
  ]
  const columns: Column[] = adsOnly ? [
    ...common, ['directAds', 'Iklan langsung', p => money(p.directAds)], ['estimatedAds', 'Iklan estimasi', p => money(p.estimatedAds)],
    ['ads', 'Total iklan', p => money(p.ads)], ['attributed', 'Omzet teratribusi', p => p.attributedKnown ? money(p.attributed) : '—'],
    ['adRoas', 'ROAS iklan', p => ratio(p.adRoas)], ['breakEven', 'Break-even ROAS', p => ratio(p.breakEven)],
    ['targetRoas', 'Target ROAS', p => ratio(p.targetRoas)], ['contributionMargin', 'Margin sebelum iklan', p => percent(p.contributionMargin)],
    ['attributedProfit', 'Estimasi laba teratribusi', p => amountOrMissing(p.attributedProfit)],
    ['maxAdSpend', 'Biaya iklan maksimum', p => amountOrMissing(p.maxAdSpend)], ['maxAdPerUnit', 'Biaya maksimum per unit', p => amountOrMissing(p.maxAdPerUnit)],
  ] : [
    ...common, ['actualUnits', 'Unit aktual', p => units(p.actualUnits)], ['estimatedUnits', 'Unit estimasi', p => units(p.estimatedUnits)],
    ['revenue', 'Omzet', p => money(p.revenue)], ['fees', 'Potongan Shopee', p => money(p.fees)], ['ads', 'Iklan', p => `${money(p.ads)}${p.estimatedAds ? ' (est.)' : ''}`],
    ['cost', 'HPP per unit', p => editable && p.isProduct ? <input type="number" min="0" step="1" placeholder="Belum diisi" aria-label={`HPP ${p.name ?? p.productId ?? p.key}`} key={`${p.costKey}-${p.cost}`} defaultValue={p.cost}
      onBlur={e => {
        const cost = wholeAmount(e.target.value)
        if (e.target.validity.badInput || (e.target.value && cost === undefined)) e.target.value = String(p.cost ?? '')
        else if (cost === undefined && p.costKey !== p.key) e.target.value = String(p.cost ?? '')
        else if (cost !== p.cost) onCosts?.([{ product: p, cost }])
      }}/> : amountOrMissing(p.cost)],
    ['hpp', 'Total HPP', p => p.costIncomplete || p.unitIncomplete || p.cost === undefined ? '—' : money(p.hpp)],
    ['profit', 'Keuntungan setelah HPP dan iklan', p => p.dataIncomplete ? '—' : money(p.profit)],
    ['perUnit', 'Keuntungan per unit', p => p.dataIncomplete ? '—' : amountOrMissing(p.perUnit)],
    ['margin', 'Margin', p => p.dataIncomplete ? '—' : percent(p.margin)],
    ['roas', 'ROAS keseluruhan produk', p => p.roas === null ? '—' : `${ratio(p.roas)}${report.roasStatus !== 'complete' || p.estimatedAds ? ' (est.)' : ''}`],
    ['targetDelta', 'Selisih target per unit', p => amountOrMissing(p.targetDelta)],
  ]
  const adCards = [
    ['Total biaya iklan', money(report.ads)], ['Omzet teratribusi', report.attributedKnown ? money(report.attributed) : '—'],
    ['ROAS iklan agregat', ratio(report.reportedAdRoas)], ['GMV langsung', report.directGmvKnown ? money(report.adDirectGmv) : '—'],
    ['ROAS langsung', ratio(report.reportedDirectRoas)],
    ['Biaya iklan belum teralokasi', money(report.reconciliation.unallocatedAds)],
  ]
  return <>
    {adsOnly && <div className="kpis">{adCards.map(([name, value]) => <article className="card kpi" key={name}><div>{name}</div><strong>{value}</strong></article>)}</div>}
    <section className="card panel">
      <div className="panel-heading"><div><h3>{adsOnly ? 'Performa iklan per produk' : 'Kinerja per produk'}</h3><p>{visible.length} hasil{!adsOnly && ` · ${knownProducts.filter(p => p.cost !== undefined && !p.costIncomplete).length} dari ${knownProducts.length} produk memiliki HPP`}</p></div>
      <div className="actions"><input aria-label="Cari produk" value={query} onChange={e => setQuery(e.target.value)} placeholder="Cari produk, ID, atau SKU…" />
        {!adsOnly && <><select aria-label="Filter produk" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Semua produk</option><option value="negative">Produk merugi</option><option value="missing">HPP belum lengkap</option></select>
        <select aria-label="Urutkan produk" defaultValue="profit" onChange={e => { const [key, descending] = sortModes[e.target.value as keyof typeof sortModes]; setSort({ key, descending }) }}><option value="profit">Produk paling menguntungkan</option><option value="sales">Produk terlaris</option><option value="margin">Margin terendah</option></select></>}
      </div></div>
      <div className="actions">{targetField}
        {editable && <><input aria-label="HPP massal" placeholder="HPP massal (Rp)" type="number" min="0" step="1" value={bulk} onChange={e => setBulk(e.target.value)}/>
        <button disabled={!selected.length || wholeAmount(bulk) === undefined} onClick={() => {
          const cost = wholeAmount(bulk)
          if (cost === undefined) return
          onCosts?.(knownProducts.filter(p => selected.includes(p.key)).map(product => ({ product, cost })))
          setSelected([]); setBulk('')
        }}>Simpan HPP untuk {selected.length} produk</button></>}
      </div>
      {adsOnly && <p className="muted"><CircleHelp size={14}/> Estimasi laba teratribusi memakai margin kontribusi produk pada periode yang sama dan biaya iklan langsung produk.</p>}
      <div className="scroll"><table><thead><tr>
        {editable && <th><input aria-label="Pilih semua produk" type="checkbox" checked={visibleProducts.length > 0 && visibleProducts.every(p => selected.includes(p.key))}
          onChange={e => setSelected(e.target.checked ? [...new Set([...selected, ...visibleProducts.map(p => p.key)])] : selected.filter(key => !visibleProducts.some(p => p.key === key)))}/></th>}
        {columns.map(([key, name]) => <th key={key}><button onClick={() => setSort({ key, descending: sort.key === key ? !sort.descending : true })}>{name} {sort.key === key && (sort.descending ? '↓' : '↑')}</button></th>)}
        <th>{adsOnly ? 'Evaluasi iklan' : 'Status data dan keuntungan'}</th></tr></thead><tbody>
        {visible.map(p => <tr key={p.key}>
          {editable && <td>{p.isProduct && <input type="checkbox" aria-label={`Pilih ${p.name ?? p.key}`} checked={selected.includes(p.key)} onChange={e => setSelected(e.target.checked ? [...selected, p.key] : selected.filter(key => key !== p.key))}/>}</td>}
          {columns.map(([key,, format]) => <td key={key}>{format(p)}</td>)}
          <td>{adsOnly ? p.adEvaluation : p.dataIncomplete ? resultStatus.unavailable : <span className={p.profit < 0 ? 'loss badge' : 'badge'}>
            {p.profit < 0 ? <ArrowDownRight size={13}/> : <ArrowUpRight size={13}/>} {p.profit < 0 ? 'Rugi' : p.profit > 0 ? 'Untung' : 'Impas'} · {p.estimatedUnits || p.estimatedAds || report.netStatus === 'estimated' ? resultStatus.estimated : resultStatus.complete}
          </span>}</td></tr>)}
        {!visible.length && <tr><td colSpan={columns.length + (editable ? 2 : 1)}>Belum ada data yang sesuai.</td></tr>}
      </tbody></table></div>
    </section>
  </>
}
