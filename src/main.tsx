import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownToLine, ArrowUpRight, BarChart3, Boxes, CalendarDays, Database, FlaskConical, LayoutDashboard, Megaphone, Plus, ShieldCheck, Store as StoreIcon, Upload, WalletCards, Receipt, ClipboardCheck, CalendarRange, Layers, ListChecks, Menu, PanelLeftClose, PanelLeftOpen, Settings2, ChevronRight, CircleCheck, CircleAlert, X, LoaderCircle } from 'lucide-react'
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
import { ConfirmationProvider, Modal, useConfirmation, usePreference } from './ui'
import './styles.css'

const ImportView = lazy(() => import('./ImportView').then(module => ({ default: module.ImportView })))

const groups = [
  { label: 'Dashboard', items: [['dashboard', 'Ringkasan', LayoutDashboard]] },
  { label: 'Analisis', items: [
    ['products', 'Analisis Produk', BarChart3], ['ads', 'Analisis Iklan', Megaphone],
    ['profitLoss', 'Laporan Laba Rugi', Receipt], ['comparison', 'Perbandingan Periode', CalendarRange], ['consolidated', 'Analisis Semua Toko', Layers],
  ] },
  { label: 'Manajemen', items: [
    ['import', 'Impor Laporan', Upload], ['costs', 'Database HPP', Boxes], ['expenses', 'Biaya Operasional', WalletCards], ['stores', 'Manajemen Toko', StoreIcon],
  ] },
  { label: 'Data dan Pengaturan', items: [
    ['reconciliation', 'Rekonsiliasi', ClipboardCheck], ['quality', 'Kualitas Data', ListChecks], ['data', 'Ekspor dan Backup', Database], ['settings', 'Pengaturan', Settings2],
  ] },
] as const
type Tab = typeof groups[number]['items'][number][0]
type Selection = Period & { baseline: Period; basis: 'order' | 'settlement' }
const emptyPeriod = { from: '', to: '' }
const descriptions: Record<Tab, string> = {
  dashboard: 'Pantau penjualan, keuntungan, dan kesehatan data toko.',
  products: 'Cari produk, tinjau margin, dan kelola HPP dalam satu tabel.',
  ads: 'Tinjau biaya, atribusi, dan kelayakan iklan dari laporan Shopee.',
  profitLoss: 'Telusuri penjualan bersih, biaya, dan laba pada periode terpilih.',
  comparison: 'Bandingkan dua periode dengan basis tanggal yang sama.',
  consolidated: 'Lihat hasil gabungan seluruh toko lokal.',
  import: 'Impor laporan Shopee dan kelola riwayat per berkas.',
  costs: 'Kelola harga pokok per produk, SKU, atau variasi.',
  expenses: 'Catat biaya toko dan biaya bersama tanpa menghitung HPP dua kali.',
  stores: 'Kelola toko yang tersimpan di perangkat ini.',
  reconciliation: 'Bandingkan nilai sumber Shopee dengan hasil perhitungan.',
  quality: 'Temukan data yang perlu diperbaiki sebelum memakai angka final.',
  data: 'Unduh laporan dan cadangkan data seluruh toko.',
  settings: 'Atur tampilan dan basis tanggal bawaan.',
}
const number = (value: string) => /^\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined
const reason = (err: unknown) => err instanceof Error ? err.message : 'Operasi gagal.'

function Costs({ store, report, update, notify }: { store: Store; report: ReturnType<typeof analyze>; update: (updates: { product: Product; cost?: number }[]) => void; notify: (text: string, tone?: 'success' | 'error') => void }) {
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
    if (!hasIdentity(product) || cost === undefined) { notify('Masukkan minimal satu ID produk dan HPP dalam Rupiah bulat.', 'error'); return }
    merge([{ ...product, cost }])
    form.reset()
    notify('HPP berhasil disimpan.')
  }
  return <>
    <div className="section-title"><h2>Database HPP</h2><p>Atur harga pokok satuan untuk {store.name}.</p></div>
    <section className="card panel"><h3>Tambah atau perbarui HPP</h3><form className="form-grid" onSubmit={add}>
      <label>Nama produk<input name="name" /></label><label>Product ID<input name="productId" /></label><label>SKU<input name="sku" /></label><label>Variation ID<input name="variationId" /></label><label>HPP per unit (Rp)<input name="cost" type="number" min="0" step="1" required /></label><button className="primary align-end">Simpan HPP</button>
    </form></section>
    <section className="card panel"><div className="panel-heading"><div><h3>Daftar HPP</h3><p>{costs.size} dari {catalog.size} identitas produk memiliki HPP. Perubahan tersimpan otomatis.</p></div><div className="actions"><label className="button">Impor CSV<input hidden type="file" accept=".csv" onChange={async e => {
      const file = e.currentTarget.files?.[0]
      e.currentTarget.value = ''
      if (file) try { const rows = await importCosts(file); merge(rows); notify(`${rows.length} HPP diimpor.`) } catch (err) { notify(reason(err), 'error') }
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
        if (e.target.validity.badInput || (value && number(value) === undefined)) { notify('Masukkan HPP dalam Rupiah bulat.', 'error'); e.target.value = String(costs.get(key)?.cost ?? ''); return }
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
  const [sidebarCollapsed, setSidebarCollapsed] = usePreference('sidebar', false)
  const [density, setDensity] = usePreference<'comfortable' | 'compact'>('density', 'comfortable')
  const [defaultBasis, setDefaultBasis] = usePreference<Selection['basis']>('default-basis', 'order')
  const [selections, setSelections] = usePreference<Record<string, Selection>>('filters', {})
  const [mobileOpen, setMobileOpen] = useState(false)
  const [message, setMessage] = useState<{ text: string; tone: 'success' | 'error' }>()
  const heading = useRef<HTMLHeadingElement>(null)
  const confirm = useConfirmation()
  const [draft, setDraft] = useState('')
  useEffect(() => { void load().then(loadedState => { setState(loadedState); setLoaded(true) }).catch(() => setStorageError('IndexedDB tidak dapat dibuka. Mode demo tetap tersedia.')) }, [])
  useEffect(() => {
    if (loaded) void save(state).then(() => setStorageError('')).catch(err => setStorageError(err instanceof Error ? err.message : 'Penyimpanan lokal gagal. Ekspor backup untuk menyimpan data sesi ini.'))
  }, [state, loaded])
  const active = state.stores.find(s => s.id === state.active) ?? state.stores[0]
  const store = demoMode ? demo : active
  const selectionKey = demoMode ? 'demo' : active?.id ?? 'local'
  const defaultSelection: Selection = {
    ...(demoMode ? { from: '2026-04-01', to: '2026-05-31' } : emptyPeriod),
    basis: defaultBasis, baseline: emptyPeriod,
  }
  const { from, to, basis, baseline } = selections[selectionKey] ?? defaultSelection
  const setSelection = (patch: Partial<Selection>) => setSelections(current => ({
    ...current, [selectionKey]: { ...(current[selectionKey] ?? defaultSelection), ...patch },
  }))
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
    if (!store || !report || invalidRange || (!['dashboard', 'comparison', 'data'].includes(tab))) return undefined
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
  const updateCosts = (updates: { product: Product; cost?: number }[]) => {
    changeStore(s => ({ ...s, costs: setCosts(s.costs, updates) }))
    notify('HPP berhasil disimpan.')
  }
  const context = `${store?.name ?? 'LaporanKeuntungan'} · ${demoMode ? 'DEMO SINTETIS · ' : ''}${basis === 'order' ? 'Tanggal pesanan' : 'Tanggal pencairan'} · ${inRange.from || 'awal'} s.d. ${inRange.to || 'akhir'}`
  const notify = (text: string, tone: 'success' | 'error' = 'success') => setMessage({ text, tone })
  function navigate(next: Tab) {
    setMessage(undefined)
    setMobileOpen(false)
    setTab(next)
    requestAnimationFrame(() => { heading.current?.focus({ preventScroll: true }); window.scrollTo(0, 0) })
  }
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
    setDemo(!demoMode)
    navigate('dashboard')
  }
  const storeForm = <form className="actions" onSubmit={create}><input aria-label="Nama toko baru" placeholder="Nama toko baru" value={draft} onChange={e => setDraft(e.target.value)} required/><button className="primary" disabled={!loaded}><Plus size={16}/> Tambah toko</button></form>
  const copy = () => navigator.clipboard.writeText([context, ...stats.map(([name, value]) => `${name}  ${value}`), ...(report?.warnings ?? [])].join('\n')).then(() => notify('Ringkasan disalin.'))
  const run = (operation: () => Promise<unknown>, success?: string) => {
    void operation().then(() => { if (success) notify(success) }).catch(err => notify(reason(err), 'error'))
  }
  const isAnalysis = ['dashboard', 'products', 'ads', 'profitLoss', 'reconciliation', 'quality', 'comparison', 'consolidated', 'expenses', 'data'].includes(tab)
  const exportTable = (table: BusinessReportTable, format: 'xlsx' | 'pdf') => run(() => exportBusiness([table],
    format, tab === 'consolidated' ? context.replace(/^.*? · /, 'Semua toko · ') : context), 'Laporan berhasil diekspor.')
  const reportsForExport = report && store && tab === 'data' ? [
    profitLossTable(report), operatingExpensesTable(report, store.name), reconciliationTable(report), qualityTable(report),
    ...(comparison ? [comparisonTable(comparison)] : []),
    ...(consolidated ? [consolidatedTable(consolidated)] : []),
  ] : []
  const group = groups.find(group => group.items.some(([key]) => key === tab))!
  const title = tab === 'dashboard' ? 'Ringkasan keuangan' : group.items.find(([key]) => key === tab)![1]
  const navigation = <nav aria-label="Navigasi utama">{groups.map(group => <section className="nav-group" key={group.label} aria-label={group.label}>
    <p className="nav-label">{group.label}</p>
    {group.items.map(([key, name, Icon]) => <button key={key} type="button" aria-label={name} title={name} aria-current={tab === key ? 'page' : undefined}
      className={tab === key ? 'nav-item selected' : 'nav-item'} onClick={() => navigate(key)}><Icon size={19} aria-hidden="true"/><span>{name}</span></button>)}
  </section>)}</nav>
  const activeStore = <label className="store-switch"><StoreIcon size={17} aria-hidden="true"/><span className="store-label">Toko aktif</span>
    <select aria-label="Pilih toko aktif" value={demoMode ? '__demo' : active?.id ?? ''} onChange={e => {
      if (!e.target.value || e.target.value === '__demo') return
      const id = e.target.value
      setState(previous => ({ ...previous, active: id }))
      setDemo(false)
    }}><option value="" disabled>Pilih toko</option>{demoMode && <option value="__demo">Toko Demo</option>}
      {state.stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
  </label>
  const status = tab === 'consolidated' && consolidated ? (consolidated.complete ? 'complete' : 'estimated') : report?.netStatus
  const headerExport = report && store && !invalidRange ? tab === 'profitLoss' ? profitLossTable(report)
    : tab === 'reconciliation' ? reconciliationTable(report) : tab === 'expenses' ? operatingExpensesTable(report, store.name)
      : tab === 'comparison' && comparison ? comparisonTable(comparison)
        : tab === 'consolidated' && consolidated ? consolidatedTable(consolidated) : undefined : undefined
  const primary = headerExport ? <ReportExport onExport={format => exportTable(headerExport, format)}/>
    : tab === 'dashboard' || tab === 'products' || tab === 'ads' ? <button className="primary" onClick={() => navigate(tab === 'products' ? 'costs' : 'import')}>
      {tab === 'products' ? <Boxes size={17}/> : <Upload size={17}/>}{tab === 'products' ? 'Kelola HPP' : 'Impor laporan'}</button>
      : tab === 'import' && store && !demoMode ? <button className="primary" onClick={() => document.getElementById('upload-reports')?.click()}><Upload size={17}/> Pilih laporan</button> : null
  return <div className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''} density-${density}`}>
    <a className="skip-link" href="#page-title">Lewati ke konten</a>
    <aside className="sidebar">
      <div className="sidebar-head">
        <button className="brand" type="button" onClick={() => navigate('dashboard')} aria-label="LaporanKeuntungan — buka Ringkasan">
          <span className="brand-icon"><BarChart3 size={20}/></span><span className="brand-name">Laporan<span>Keuntungan</span><small>Analitik seller Shopee</small></span>
        </button>
        <button className="icon-button collapse-button" type="button" aria-label={sidebarCollapsed ? 'Perbesar sidebar' : 'Perkecil sidebar'}
          title={sidebarCollapsed ? 'Perbesar sidebar' : 'Perkecil sidebar'} aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed(value => !value)}>
          {sidebarCollapsed ? <PanelLeftOpen size={17}/> : <PanelLeftClose size={17}/>}
        </button>
      </div>
      {navigation}
      <div className="sidebar-foot" title="Data tersimpan di browser ini"><ShieldCheck size={18}/><div><strong>Penyimpanan lokal</strong><small>Data tersimpan di browser ini</small></div></div>
    </aside>
    {mobileOpen && <Modal title="Navigasi LaporanKeuntungan" kind="mobile-navigation" onDismiss={() => setMobileOpen(false)} drawer>{navigation}</Modal>}
    <div className="workspace">
    <div className="topbar">
      <div className="topbar-start"><button className="icon-button mobile-menu" type="button" aria-label="Buka menu navigasi" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}><Menu size={21}/></button>
        <div className="breadcrumb"><span>{group.label}</span><ChevronRight size={14} aria-hidden="true"/><span>{tab === 'dashboard' ? 'Ringkasan' : title}</span></div>
      </div>
      {activeStore}
    </div>
    <main>
      <header className="top"><div><h1 id="page-title" ref={heading} tabIndex={-1}>{title}</h1><p>{descriptions[tab]}</p></div>
        <div className="actions page-actions">{(tab === 'dashboard' || demoMode) && <button onClick={chooseDemo}><FlaskConical size={16}/>{demoMode ? 'Keluar demo' : 'Lihat demo'}</button>}{primary}</div>
      </header>
      {demoMode && <p className="demo-banner"><FlaskConical size={17}/> <span><strong>Mode demo</strong> · Seluruh transaksi dan angka adalah data sintetis.</span></p>}
      {storageError && <p className="notice error-notice" role="alert">{storageError}</p>}
      {message && <div className={`toast toast-${message.tone}`} role={message.tone === 'error' ? 'alert' : 'status'}>
        {message.tone === 'error' ? <CircleAlert size={19}/> : <CircleCheck size={19}/>}{message.text}
        <button className="icon-button" aria-label="Tutup notifikasi" onClick={() => setMessage(undefined)}><X size={16}/></button>
      </div>}
      {store && isAnalysis && <section className="filterbar card" aria-label="Filter laporan">
        <div className="filter-heading"><CalendarDays size={19}/><strong>Periode laporan</strong></div>
        <div className="filter-fields"><label>Dari <input aria-label="Tanggal mulai" type="date" value={from} onChange={e => setSelection({ from: e.target.value })}/></label>
          <label>Sampai <input aria-label="Tanggal akhir" type="date" value={to} onChange={e => setSelection({ to: e.target.value })}/></label>
          <label>Basis <select aria-label="Basis tanggal" value={basis} onChange={e => setSelection({ basis: e.target.value as Selection['basis'] })}><option value="order">Tanggal pesanan</option><option value="settlement">Tanggal pencairan</option></select></label>
          <button className="text-button filter-reset" onClick={() => setSelection({ ...emptyPeriod, baseline: emptyPeriod })}>Reset</button></div>
        {status && <button className={`status-pill ${status}`} type="button" onClick={() => navigate('quality')} title="Buka Kualitas Data">
          {status === 'complete' ? <CircleCheck size={15}/> : <CircleAlert size={15}/>}
          {status === 'complete' ? 'Data tercatat' : status === 'estimated' ? 'Estimasi' : 'Data belum lengkap'}
        </button>}
      </section>}
      {invalidRange && isAnalysis && <p className="notice" role="alert">Tanggal mulai melebihi tanggal akhir. {tab === 'comparison' || tab === 'consolidated' ? 'Perbaiki tanggal untuk menghitung laporan.' : 'Laporan sementara menampilkan seluruh periode.'}</p>}
      {!loaded && !storageError && !demoMode && <p className="loading-state card" role="status"><LoaderCircle size={20}/> Memuat data toko…</p>}
      {(loaded || storageError) && !store && !['stores', 'data', 'settings'].includes(tab) && <section className="card empty"><span className="empty-icon"><WalletCards size={30}/></span><h2>Siapkan toko pertama Anda</h2><p>Buat toko untuk mulai mengimpor laporan dan melihat keuntungan.</p>{storeForm}<button className="text-button" onClick={chooseDemo}>Jelajahi dengan data demo <ArrowUpRight size={15}/></button></section>}
      {report && tab === 'dashboard' && <Dashboard key={store?.id} report={report} onTarget={updateTarget} comparison={comparison} onCompare={() => navigate('comparison')} onNavigate={navigate}/>}
      {report && (tab === 'products' || tab === 'ads') && <><Notices report={report}/><ProductTable key={`${store?.id}-${tab}`} preferenceKey={tab} report={report} adsOnly={tab === 'ads'} onCosts={demoMode ? undefined : updateCosts} onTarget={updateTarget} onMapping={updateMapping}/></>}
      {store && (tab === 'import' || tab === 'costs') && (demoMode ? <section className="card panel"><h3>Gunakan toko lokal untuk mengubah data</h3><div className="actions"><button onClick={chooseDemo}>Keluar demo</button>{storeForm}</div></section> : tab === 'import' ? <Suspense fallback={<p className="loading-state card" role="status"><LoaderCircle size={20}/> Memuat modul impor…</p>}><ImportView key={store.id} store={store} onOptions={options => changeStore(s => ({ ...s, shopee: { ...s.shopee, ...options } }))}
        onSave={next => {
          changeStore(s => ({ ...s, orders: next.orders, income: next.income, ads: next.ads, adBalances: next.adBalances,
            reportImports: next.reportImports, importArchive: next.importArchive, shopee: next.shopee }))
          notify('Perubahan laporan tersimpan.')
        }}/></Suspense> : report && <Costs key={store.id} report={report} store={store} notify={notify} update={updateCosts}/>)}
      {tab === 'stores' && <><section className="card panel"><h3>Toko lokal</h3>{storeForm}<div className="scroll"><table><thead><tr><th>Nama toko</th><th>Laporan tersimpan</th><th>Aksi</th></tr></thead><tbody>{state.stores.map(s => <tr key={s.id}><td><input aria-label={`Nama toko ${s.name}`} defaultValue={s.name} onBlur={e => {
        const name = e.target.value.trim()
        if (!name) { e.target.value = s.name; return }
        if (name !== s.name) setState(previous => ({ ...previous, stores: previous.stores.map(row => row.id === s.id ? { ...row, name } : row) }))
      }}/></td><td>{s.orders.length + s.income.length + s.ads.length + (s.adBalances?.length ?? 0)} baris</td><td><div className="actions"><button onClick={() => { setState(p => ({ ...p, active: s.id })); setDemo(false); navigate('dashboard') }}>Pilih</button><button className="danger" onClick={async () => {
        if (!await confirm({ title: `Hapus ${s.name}?`, message: `Hapus ${s.name} beserta laporan, HPP, dan biaya operasionalnya?`, action: 'Hapus toko', destructive: true })) return
        setState(previous => { const stores = previous.stores.filter(r => r.id !== s.id); return { ...previous, stores, active: previous.active === s.id ? stores[0]?.id ?? '' : previous.active } })
        notify('Toko dihapus.')
      }}>Hapus</button></div></td></tr>)}</tbody></table></div></section>
      </>}
      {tab === 'comparison' && store && <>
        <ComparisonControls baseline={baseline} onChange={value => setSelection({ baseline: value })} comparison={comparison}/>
        {comparison && <BusinessReportPanel table={comparisonTable(comparison)}/>}
      </>}
      {tab === 'consolidated' && consolidated && <BusinessReportPanel table={consolidatedTable(consolidated)}/>}
      {report && tab === 'quality' && <QualityView report={report} onNavigate={navigate}/>}
      {report && tab === 'profitLoss' && <ProfitLossView report={report}/>}
      {report && tab === 'reconciliation' && <ReconciliationView report={report}/>}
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
          }))}
          onConfirmZero={(from, to) => setState(current => ({
            ...current,
            stores: current.stores.map(s => s.id === store.id ? {
              ...s,
              operatingExpenseConfirmedPeriods: [
                ...(s.operatingExpenseConfirmedPeriods ?? []).filter(period => period.from !== from || period.to !== to),
                { from, to },
              ],
            } : s),
          }))}/>)}
      {tab === 'settings' && <section className="card panel settings-panel"><h2>Preferensi tampilan</h2>
        <div className="setting-row"><div><h3>Kerapatan tabel</h3><p className="muted">Atur jarak antarbaris pada tabel analisis dan laporan.</p></div>
          <select aria-label="Kerapatan tabel" value={density} onChange={e => setDensity(e.target.value === 'compact' ? 'compact' : 'comfortable')}>
            <option value="comfortable">Nyaman</option><option value="compact">Ringkas</option></select></div>
        <div className="setting-row"><div><h3>Basis tanggal bawaan</h3><p className="muted">Dipakai saat toko belum memiliki filter tersimpan.</p></div>
          <select aria-label="Basis tanggal bawaan" value={defaultBasis} onChange={e => setDefaultBasis(e.target.value === 'settlement' ? 'settlement' : 'order')}>
            <option value="order">Tanggal pesanan</option><option value="settlement">Tanggal pencairan</option></select></div>
        <div className="setting-row"><div><h3>Sidebar desktop</h3><p className="muted">Sembunyikan label menu untuk memberi ruang pada tabel.</p></div>
          <button aria-pressed={sidebarCollapsed} onClick={() => setSidebarCollapsed(value => !value)}>{sidebarCollapsed ? 'Perbesar sidebar' : 'Perkecil sidebar'}</button></div>
        {!demoMode && store && <><div className="setting-row"><div><h3>Tarif PPN iklan</h3><p className="muted">Nilai simulasi awal 11%. Tidak dihitung ganda dengan PPN yang sudah tercatat.</p></div>
          <input aria-label="Tarif PPN iklan" type="number" min="0" max="100" step="0.01" value={store.adTax?.rate ?? 11}
            onChange={e => changeStore(s => ({ ...s, adTax: { rate: Number(e.target.value), costIncludesVat: s.adTax?.costIncludesVat ?? false, actualVat: s.adTax?.actualVat } }))}/></div>
        <div className="setting-row"><div><h3>Status PPN pada biaya iklan</h3><p className="muted">Pilih apakah biaya laporan sudah atau belum termasuk PPN.</p></div>
          <select aria-label="Status PPN biaya iklan" value={store.adTax?.costIncludesVat ? 'included' : 'excluded'} onChange={e => changeStore(s => ({ ...s, adTax: { rate: s.adTax?.rate ?? 11, costIncludesVat: e.target.value === 'included', actualVat: s.adTax?.actualVat } }))}>
            <option value="excluded">Belum termasuk PPN</option><option value="included">Sudah termasuk PPN</option></select></div>
        <div className="setting-row"><div><h3>PPN aktual berdasarkan faktur</h3><p className="muted">Kosongkan untuk memakai estimasi tarif PPN.</p></div>
          <input aria-label="PPN aktual iklan" type="number" min="0" step="1" value={store.adTax?.actualVat ?? ''}
            onChange={e => changeStore(s => ({ ...s, adTax: { rate: s.adTax?.rate ?? 11, costIncludesVat: s.adTax?.costIncludesVat ?? false, actualVat: e.target.value === '' ? undefined : Number(e.target.value) } }))}/></div></>}
      </section>}
      {tab === 'data' && <><section className="card panel"><h3>Ekspor laporan</h3><p className="muted">{report ? context : 'Pilih toko untuk mengekspor laporan.'}</p><div className="actions"><button disabled={!report} onClick={() => report && run(() => excel(report, stats, context, reportsForExport), 'Laporan Excel berhasil diekspor.')}><ArrowDownToLine size={16}/> Excel</button><button disabled={!report} onClick={() => report && run(() => pdf(report, stats, context, reportsForExport), 'Laporan PDF berhasil diekspor.')}><ArrowDownToLine size={16}/> PDF</button><button disabled={!report} onClick={() => run(copy)}>Salin ringkasan</button></div></section>
      <section className="card panel"><h3>Backup dan restore</h3><p className="muted">Backup berisi laporan, HPP dan biaya operasional dari semua toko lokal.</p><div className="actions"><button onClick={() => download('laporan-keuntungan-backup.json', JSON.stringify({ version: 1, state }, null, 2), 'application/json')} disabled={!loaded}>Unduh backup</button><label className={`button ${loaded ? '' : 'disabled'}`}>Pulihkan backup<input type="file" hidden disabled={!loaded} accept=".json" onChange={async e => {
        const file = e.target.files?.[0]
        e.currentTarget.value = ''
        if (!file) return
        try {
          const restored = restore(JSON.parse(await file.text()))
          if (state.stores.length && !await confirm({ title: 'Pulihkan backup?', message: 'Isi backup akan mengganti seluruh data toko yang tersimpan di browser ini.', action: 'Pulihkan backup', destructive: true })) return
          setState(restored); setDemo(false); notify('Backup dipulihkan.')
        } catch (err) { notify(reason(err), 'error') }
      }}/></label></div></section></>}
      <footer><ShieldCheck size={15}/> Pemrosesan laporan di perangkat Anda</footer>
    </main>
    </div>
  </div>
}
createRoot(document.getElementById('root')!).render(<ConfirmationProvider><App/></ConfirmationProvider>)
