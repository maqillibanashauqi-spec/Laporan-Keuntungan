import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownToLine, ArrowUpRight, BarChart3, Boxes, CalendarDays, Database, FlaskConical, LayoutDashboard, Megaphone, Plus, ShieldCheck, Store as StoreIcon, Upload, WalletCards, Receipt, ClipboardCheck, CalendarRange, Layers, ListChecks } from 'lucide-react'
import { setCosts } from './costs'
import { analyze } from './engine'
import { Dashboard, Notices, ProductTable, summary } from './Dashboard'
import { BusinessReportPanel, ComparisonControls, QualityView, ReportExport } from './BusinessViews'
import { comparisonPeriods, consolidatedAnalysis, type Period } from './businessAnalysis'
import { comparisonTable, consolidatedTable, operatingExpensesTable, profitLossTable, qualityTable, reconciliationTable, type BusinessReportTable, type Comparison } from './businessTables'
import { ExpensesView, ProfitLossView, ReconciliationView } from './FinanceViews'
import { sharedExpensesFor } from './expenses'
import { demo } from './demo'
import { hasIdentity, identity, newStore, type Cost, type Product, type Store } from './model'
import { load, save, type State } from './storage'
import { download, excel, exportBusiness, exportCosts, importCosts, pdf, restore } from './transfer'
import './styles.css'

const ImportView = lazy(() => import('./ImportView').then(module => ({ default: module.ImportView })))

const tabs = [
  ['dashboard', 'Ringkasan', LayoutDashboard], ['products', 'Analisis produk', BarChart3], ['ads', 'Analisis iklan', Megaphone],
  ['comparison', 'Perbandingan Periode', CalendarRange], ['consolidated', 'Analisis Multi-Toko', Layers],
  ['quality', 'Pusat Kualitas Data', ListChecks], ['profitLoss', 'Laporan Laba Rugi', Receipt], ['reconciliation', 'Rekonsiliasi', ClipboardCheck],
  ['import', 'Impor laporan', Upload], ['costs', 'Database HPP', Boxes], ['expenses', 'Biaya Operasional', WalletCards], ['stores', 'Manajemen toko', StoreIcon], ['data', 'Ekspor & backup', Database],
] as const
type Tab = typeof tabs[number][0]
const number = (value: string) => /^\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined
const reason = (err: unknown) => err instanceof Error ? err.message : 'Operasi gagal.'

function Costs({ store, report, update, notify }: { store: Store; report: ReturnType<typeof analyze>; update: (updates: { product: Product; cost?: number }[]) => void; notify: (text: string) => void }) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [bulk, setBulk] = useState('')
  const [missing, setMissing] = useState(false)
  const catalog = new Map(report.costCatalog.map(row => [row.key, row.product]))
  const costs = new Map(report.costCatalog.flatMap(row => row.resolved ? [[row.key, row.resolved] as const] : []))
  const visible = [...catalog].filter(([key, p]) => (!missing || !costs.has(key)) && [p.name, p.productId, p.sku, p.variationId, p.variation].join(' ').toLowerCase().includes(query.toLowerCase()))
  const merge = (rows: Cost[]) => update(rows.map(row => ({ product: row, cost: row.cost })))
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const field = (key: string) => String(values.get(key) ?? '').trim()
    const product = { name: field('name'), productId: field('productId'), sku: field('sku'), variationId: field('variationId') }
    const cost = number(field('cost'))
    if (!hasIdentity(product) || cost === undefined) { notify('Masukkan minimal satu ID produk dan HPP dalam Rupiah bulat.'); return }
    merge([{ ...product, cost }])
    form.reset()
  }
  return <>
    <div className="section-title"><h2>Database HPP</h2><p>Atur harga pokok satuan untuk {store.name}.</p></div>
    <section className="card panel"><h3>Tambah atau perbarui HPP</h3><form className="form-grid" onSubmit={add}>
      <label>Nama produk<input name="name" /></label><label>Product ID<input name="productId" /></label><label>SKU<input name="sku" /></label><label>Variation ID<input name="variationId" /></label><label>HPP per unit (Rp)<input name="cost" type="number" min="0" step="1" required /></label><button className="primary align-end">Simpan HPP</button>
    </form></section>
    <section className="card panel"><div className="panel-heading"><div><h3>Daftar HPP</h3><p>{costs.size} dari {catalog.size} identitas produk memiliki HPP. Perubahan tersimpan otomatis.</p></div><div className="actions"><label className="button">Impor CSV<input hidden type="file" accept=".csv" onChange={async e => {
      const file = e.currentTarget.files?.[0]
      e.currentTarget.value = ''
      if (file) try { const rows = await importCosts(file); merge(rows); notify(`${rows.length} HPP diimpor.`) } catch (err) { notify(reason(err)) }
    }}/></label><button onClick={() => exportCosts(store.costs)}>Ekspor HPP</button></div></div>
    <div className="actions"><input aria-label="Cari HPP" placeholder="Cari produk atau SKU…" value={query} onChange={e => setQuery(e.target.value)}/><label className="check"><input type="checkbox" checked={missing} onChange={e => setMissing(e.target.checked)} /> HPP kosong</label><input aria-label="HPP untuk produk dipilih" type="number" min="0" step="1" placeholder="HPP massal (Rp)" value={bulk} onChange={e => setBulk(e.target.value)}/><button disabled={!selected.length || number(bulk) === undefined} onClick={() => {
      const cost = number(bulk)
      if (cost === undefined) return
      merge(selected.flatMap(key => { const p = catalog.get(key); return p ? [{ ...p, cost }] : [] }))
      setSelected([]); setBulk('')
    }}>Terapkan ke {selected.length} pilihan</button></div>
    <div className="scroll"><table><thead><tr><th><input aria-label="Pilih semua hasil" type="checkbox" checked={Boolean(visible.length) && visible.every(([key]) => selected.includes(key))} onChange={e => setSelected(e.target.checked ? [...new Set([...selected, ...visible.map(([key]) => key)])] : selected.filter(key => !visible.some(([id]) => id === key)))}/></th><th>Produk</th><th>Product ID</th><th>SKU</th><th>Variasi</th><th>HPP per unit (Rp)</th></tr></thead><tbody>
      {visible.map(([key, p]) => <tr key={key}><td><input aria-label={`Pilih ${p.name ?? p.sku ?? key}`} type="checkbox" checked={selected.includes(key)} onChange={e => setSelected(e.target.checked ? [...selected, key] : selected.filter(k => k !== key))}/></td><td>{p.name || '—'}</td><td>{p.productId || '—'}</td><td>{p.sku || '—'}</td><td>{[p.variation, p.variationId].filter(Boolean).join(' · ') || '—'}</td>
      <td><input aria-label={`HPP ${p.name ?? p.sku ?? key}`} type="number" min="0" step="1" placeholder="Belum diisi" key={costs.get(key)?.cost} defaultValue={costs.get(key)?.cost ?? ''} onBlur={e => {
        const value = e.target.value
        if (e.target.validity.badInput || (value && number(value) === undefined)) { notify('Masukkan HPP dalam Rupiah bulat.'); e.target.value = String(costs.get(key)?.cost ?? ''); return }
        if (value) { const cost = number(value)!; if (cost !== costs.get(key)?.cost) merge([{ ...p, cost }]) }
        else if (costs.has(key)) {
          if (store.costs.some(row => identity(row) === key)) update([{ product: p }])
          else e.target.value = String(costs.get(key)?.cost ?? '')
        }
      }}/></td></tr>)}
      {!visible.length && <tr><td colSpan={6}>Belum ada produk yang sesuai.</td></tr>}
    </tbody></table></div></section>
  </>
}

function App() {
  const [state, setState] = useState<State>({ stores: [], active: '' })
  const [loaded, setLoaded] = useState(false)
  const [storageError, setStorageError] = useState('')
  const [demoMode, setDemo] = useState(false)
  const [tab, setTab] = useState<Tab>('dashboard')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [baseline, setBaseline] = useState<Period>({ from: '', to: '' })
  const [basis, setBasis] = useState<'order' | 'settlement'>('order')
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState('')
  useEffect(() => { void load().then(loadedState => { setState(loadedState); setLoaded(true) }).catch(() => setStorageError('IndexedDB tidak dapat dibuka. Mode demo tetap tersedia.')) }, [])
  useEffect(() => {
    if (loaded) void save(state).then(() => setStorageError('')).catch(err => setStorageError(err instanceof Error ? err.message : 'Penyimpanan lokal gagal. Ekspor backup untuk menyimpan data sesi ini.'))
  }, [state, loaded])
  const active = state.stores.find(s => s.id === state.active) ?? state.stores[0]
  const store = demoMode ? demo : active
  const invalidRange = Boolean(from && to && from > to)
  const inRange = { from: invalidRange ? '' : from, to: invalidRange ? '' : to, basis }
  const report = useMemo(() => store ? analyze(store, { from: invalidRange ? '' : from, to: invalidRange ? '' : to, basis }, demoMode ? [] : sharedExpensesFor(state.sharedExpenses ?? [], store.id)) : null, [store, from, to, basis, invalidRange, state.sharedExpenses, demoMode])
  const updateTarget = demoMode ? undefined : (target?: number) => changeStore(s => ({ ...s, targetProfitPerUnit: target }))
  const updateMapping = demoMode ? undefined : (key: string, product: string) => changeStore(s => {
    const adMappings = { ...s.adMappings }
    if (product) adMappings[key] = product
    else delete adMappings[key]
    return { ...s, adMappings }
  })
  const comparison = useMemo<Comparison | undefined>(() => {
    if (!store || !report || invalidRange || (tab !== 'comparison' && tab !== 'data')) return undefined
    const periods = comparisonPeriods(report, { from, to, basis }, baseline)
    if (!periods) return undefined
    const shared = demoMode ? [] : sharedExpensesFor(state.sharedExpenses ?? [], store.id)
    return {
      current: { period: periods.current, report: analyze(store, { ...periods.current, basis }, shared) },
      baseline: { period: periods.baseline, report: analyze(store, { ...periods.baseline, basis }, shared) },
      basis: basis === 'order' ? 'tanggal pesanan' : 'tanggal pencairan',
    }
  }, [store, report, invalidRange, tab, basis, baseline, from, to, demoMode, state.sharedExpenses])
  const consolidated = useMemo(() => !invalidRange && (tab === 'consolidated' || tab === 'data') && (demoMode || state.stores.length > 0)
    ? consolidatedAnalysis(demoMode ? [demo] : state.stores, demoMode ? [] : state.sharedExpenses ?? [], { from, to, basis }) : undefined,
  [invalidRange, tab, demoMode, state.stores, state.sharedExpenses, from, to, basis])
  const stats = report ? summary(report) : []
  const updateCosts = (updates: { product: Product; cost?: number }[]) => changeStore(s => ({ ...s, costs: setCosts(s.costs, updates) }))
  const context = `${store?.name ?? 'LaporanKeuntungan'} · ${demoMode ? 'DEMO SINTETIS · ' : ''}${basis === 'order' ? 'Tanggal pesanan' : 'Tanggal pencairan'} · ${inRange.from || 'awal'} s.d. ${inRange.to || 'akhir'}`
  const notify = (text: string) => setMessage(text)
  function navigate(next: Tab) { setMessage(''); setTab(next) }
  function changeStore(change: (s: Store) => Store) {
    if (!active || demoMode) return
    setState(previous => ({ ...previous, stores: previous.stores.map(s => s.id === active.id ? change(s) : s) }))
  }
  function create(event: FormEvent) {
    event.preventDefault()
    if (!draft.trim() || !loaded) return
    const entry = newStore(draft.trim())
    setState(previous => ({ ...previous, stores: [...previous.stores, entry], active: entry.id }))
    setDraft('')
    setDemo(false)
    navigate('dashboard')
  }
  function chooseDemo() {
    const next = !demoMode
    setDemo(next)
    setFrom(next ? '2026-04-01' : '')
    setTo(next ? '2026-05-31' : '')
    setBasis('order')
    setBaseline({ from: '', to: '' })
    navigate('dashboard')
  }
  const storeForm = <form className="actions" onSubmit={create}><input aria-label="Nama toko baru" placeholder="Nama toko baru" value={draft} onChange={e => setDraft(e.target.value)} required/><button className="primary" disabled={!loaded}><Plus size={16}/> Tambah toko</button></form>
  const copy = () => navigator.clipboard.writeText([context, ...stats.map(([name, value]) => `${name}  ${value}`), ...(report?.warnings ?? [])].join('\n')).then(() => notify('Ringkasan disalin.'))
  const run = (operation: () => Promise<unknown>) => { void operation().catch(err => notify(reason(err))) }
  const isAnalysis = ['dashboard', 'products', 'ads', 'profitLoss', 'reconciliation', 'quality', 'comparison', 'consolidated', 'expenses'].includes(tab)
  const exportTable = (table: BusinessReportTable, format: 'xlsx' | 'pdf') => run(() => exportBusiness([table],
    format, tab === 'consolidated' ? context.replace(/^.*? · /, 'Semua toko · ') : context))
  const reportsForExport = report && store && tab === 'data' ? [
    profitLossTable(report), operatingExpensesTable(report, store.name), reconciliationTable(report), qualityTable(report),
    ...(comparison ? [comparisonTable(comparison)] : []),
    ...(consolidated ? [consolidatedTable(consolidated)] : []),
  ] : []
  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => navigate('dashboard')}><span className="brand-icon"><BarChart3 size={23}/></span><span>Laporan<span>Keuntungan</span><small>Analitik seller Shopee</small></span></button>
      <div className="store-switch"><StoreIcon size={18}/><label><small>Toko aktif</small><select aria-label="Pilih toko aktif" value={demoMode ? 'demo' : active?.id ?? ''} onChange={e => {
        if (e.target.value === 'demo') return
        setState(previous => ({ ...previous, active: e.target.value }))
        if (demoMode) chooseDemo()
        setFrom(''); setTo(''); setBaseline({ from: '', to: '' })
      }}><option value="" disabled>Pilih toko</option>{demoMode && <option value="demo">Toko Demo</option>}{state.stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></div>
      <nav aria-label="Navigasi utama">{tabs.map(([key, title, Icon]) => <div key={key}>{(key === 'dashboard' || key === 'import' || key === 'data') && <p className="nav-label">{key === 'dashboard' ? 'ANALISIS' : key === 'import' ? 'KELOLA' : 'DATA'}</p>}<button aria-current={tab === key ? 'page' : undefined} className={tab === key ? 'selected' : ''} onClick={() => navigate(key)}><Icon size={18}/>{title}</button></div>)}</nav>
      <div className="sidebar-foot"><ShieldCheck size={18}/><div><strong>Penyimpanan lokal</strong><small>Data tersimpan di browser ini</small></div></div>
    </aside>
    <main>
      <header className="top"><div><div className="breadcrumb"><span>LaporanKeuntungan</span><span> / </span>{tabs.find(t => t[0] === tab)?.[1]}</div><h1>{tab === 'dashboard' ? 'Ringkasan keuangan' : tabs.find(t => t[0] === tab)?.[1]}</h1><p>{tab === 'dashboard' ? 'Pantau penjualan, biaya, dan keuntungan toko Anda.' : tab === 'consolidated' ? 'Seluruh toko lokal' : store ? store.name : 'Kelola data toko dan laporan Shopee.'}</p></div>
        <div className="actions"><button onClick={chooseDemo}><FlaskConical size={16}/>{demoMode ? 'Keluar demo' : 'Lihat demo'}</button><button className="primary" onClick={() => navigate('import')}><Upload size={16}/> Impor laporan</button></div>
      </header>
      {demoMode && <p className="demo-banner"><FlaskConical size={17}/> <strong>Mode demo</strong> · Seluruh transaksi dan angka adalah data sintetis.</p>}
      {storageError && <p className="notice" role="alert">{storageError}</p>}
      {message && <p className="notice" role="status">{message} <button className="text-button" onClick={() => setMessage('')}>Tutup</button></p>}
      {store && isAnalysis && <div className="filterbar card"><div><CalendarDays size={18}/> <strong>Periode laporan</strong></div><div className="actions"><label>Dari <input aria-label="Tanggal mulai" type="date" value={from} onChange={e => setFrom(e.target.value)}/></label><label>Sampai <input aria-label="Tanggal akhir" type="date" value={to} onChange={e => setTo(e.target.value)}/></label><select aria-label="Basis tanggal" value={basis} onChange={e => setBasis(e.target.value as typeof basis)}><option value="order">Tanggal pesanan</option><option value="settlement">Tanggal pencairan</option></select><button className="text-button" onClick={() => { setFrom(''); setTo(''); setBaseline({ from: '', to: '' }) }}>Reset</button></div></div>}
      {invalidRange && isAnalysis && <p className="notice" role="alert">Tanggal mulai melebihi tanggal akhir. {tab === 'comparison' || tab === 'consolidated' ? 'Perbaiki tanggal untuk menghitung laporan.' : 'Laporan sementara menampilkan seluruh periode.'}</p>}
      {!store && tab !== 'stores' && tab !== 'data' && <section className="card empty"><span className="empty-icon"><WalletCards size={30}/></span><h2>Siapkan toko pertama Anda</h2><p>Buat toko untuk mulai mengimpor laporan dan melihat keuntungan.</p>{storeForm}<button className="text-button" onClick={chooseDemo}>Jelajahi dengan data demo <ArrowUpRight size={15}/></button></section>}
      {report && tab === 'dashboard' && <Dashboard key={store?.id} report={report} onTarget={updateTarget}/>}
      {report && (tab === 'products' || tab === 'ads') && <><Notices report={report}/><ProductTable key={`${store?.id}-${tab}`} report={report} adsOnly={tab === 'ads'} onCosts={demoMode ? undefined : updateCosts} onTarget={updateTarget} onMapping={updateMapping}/></>}
      {store && (tab === 'import' || tab === 'costs') && (demoMode ? <section className="card panel"><h3>Gunakan toko lokal untuk mengubah data</h3><div className="actions"><button onClick={chooseDemo}>Keluar demo</button>{storeForm}</div></section> : tab === 'import' ? <Suspense fallback={<p role="status">Memuat modul impor…</p>}><ImportView key={store.id} store={store} onOptions={options => changeStore(s => ({ ...s, shopee: { ...s.shopee, ...options } }))}
        onSave={next => changeStore(s => ({ ...s, orders: next.orders, income: next.income, ads: next.ads,
          reportImports: next.reportImports, importArchive: next.importArchive, shopee: next.shopee }))}/></Suspense> : report && <Costs key={store.id} report={report} store={store} notify={notify} update={updateCosts}/>)}
      {tab === 'stores' && <><section className="card panel"><h3>Toko lokal</h3>{storeForm}<div className="scroll"><table><thead><tr><th>Nama toko</th><th>Laporan tersimpan</th><th>Aksi</th></tr></thead><tbody>{state.stores.map(s => <tr key={s.id}><td><input aria-label={`Nama toko ${s.name}`} defaultValue={s.name} onBlur={e => {
        const name = e.target.value.trim()
        if (!name) { e.target.value = s.name; return }
        if (name !== s.name) setState(previous => ({ ...previous, stores: previous.stores.map(row => row.id === s.id ? { ...row, name } : row) }))
      }}/></td><td>{s.orders.length + s.income.length + s.ads.length} baris</td><td><div className="actions"><button onClick={() => { setState(p => ({ ...p, active: s.id })); setDemo(false); setFrom(''); setTo(''); setBaseline({ from: '', to: '' }); navigate('dashboard') }}>Pilih</button><button className="danger" onClick={() => {
        if (!confirm(`Hapus ${s.name} beserta laporan, HPP, dan biaya operasionalnya?`)) return
        setState(previous => { const stores = previous.stores.filter(r => r.id !== s.id); return { ...previous, stores, active: previous.active === s.id ? stores[0]?.id ?? '' : previous.active } })
      }}>Hapus</button></div></td></tr>)}</tbody></table></div></section>
      </>}
      {tab === 'comparison' && store && <>
        <ComparisonControls baseline={baseline} onChange={setBaseline} comparison={comparison}/>
        {comparison && <BusinessReportPanel table={comparisonTable(comparison)} onExport={format => exportTable(comparisonTable(comparison), format)}/>}
      </>}
      {tab === 'consolidated' && consolidated && <BusinessReportPanel table={consolidatedTable(consolidated)} onExport={format => exportTable(consolidatedTable(consolidated), format)}/>}
      {report && tab === 'quality' && <QualityView report={report} onNavigate={navigate}/>}
      {report && tab === 'profitLoss' && <><ReportExport onExport={format => exportTable(profitLossTable(report), format)}/><ProfitLossView report={report}/></>}
      {report && tab === 'reconciliation' && <><ReportExport onExport={format => exportTable(reconciliationTable(report), format)}/><ReconciliationView report={report}/></>}
      {store && report && tab === 'expenses' && <ReportExport onExport={format => exportTable(operatingExpensesTable(report, store.name), format)}/>}
      {store && tab === 'expenses' && (demoMode ? <section className="card panel"><h3>Gunakan toko lokal untuk mencatat biaya</h3>{storeForm}</section>
        : <ExpensesView key={store.id} store={store} stores={state.stores} sharedRows={state.sharedExpenses ?? []}
          onSave={({ expense, owner }, previous) => setState(current => {
            const all = [...current.stores.flatMap(s => s.expenses), ...(current.sharedExpenses ?? [])]
            if (!previous && expense.recurrenceId && all.some(row => row.recurrenceId === expense.recurrenceId && row.recurrenceMonth === expense.recurrenceMonth)) return current
            const update = (rows: typeof all, key: string) => [
              ...rows.filter(row => !(previous?.owner === key && row.id === previous.expense.id)),
              ...(owner === key ? [expense] : []),
            ]
            return { ...current, stores: current.stores.map(s => ({ ...s, expenses: update(s.expenses, s.id) })),
              sharedExpenses: update(current.sharedExpenses ?? [], 'shared') }
          })}
          onDelete={({ expense, owner }) => setState(current => ({
            ...current, stores: current.stores.map(s => s.id === owner ? { ...s, expenses: s.expenses.filter(row => row.id !== expense.id) } : s),
            sharedExpenses: owner === 'shared' ? current.sharedExpenses?.filter(row => row.id !== expense.id) : current.sharedExpenses,
          }))}/>)}
      {tab === 'data' && <><section className="card panel"><h3>Ekspor laporan</h3><p className="muted">{report ? context : 'Pilih toko untuk mengekspor laporan.'}</p><div className="actions"><button disabled={!report} onClick={() => report && run(() => excel(report, stats, context, reportsForExport))}><ArrowDownToLine size={16}/> Excel</button><button disabled={!report} onClick={() => report && run(() => pdf(report, stats, context, reportsForExport))}><ArrowDownToLine size={16}/> PDF</button><button disabled={!report} onClick={() => run(copy)}>Salin ringkasan</button></div></section>
      <section className="card panel"><h3>Backup dan restore</h3><p className="muted">Backup berisi laporan, HPP dan biaya operasional dari semua toko lokal.</p><div className="actions"><button onClick={() => download('laporan-keuntungan-backup.json', JSON.stringify({ version: 1, state }, null, 2), 'application/json')} disabled={!loaded}>Unduh backup</button><label className={`button ${loaded ? '' : 'disabled'}`}>Pulihkan backup<input type="file" hidden disabled={!loaded} accept=".json" onChange={async e => {
        const file = e.target.files?.[0]
        e.currentTarget.value = ''
        if (!file) return
        try {
          const restored = restore(JSON.parse(await file.text()))
          if (state.stores.length && !confirm('Ganti seluruh data toko lokal dengan isi backup?')) return
          setState(restored); setDemo(false); setFrom(''); setTo(''); setBaseline({ from: '', to: '' }); notify('Backup dipulihkan.')
        } catch (err) { notify(reason(err)) }
      }}/></label></div></section></>}
      <footer><ShieldCheck size={15}/> Pemrosesan laporan di perangkat Anda</footer>
    </main>
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
