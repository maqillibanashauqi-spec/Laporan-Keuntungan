import { deleteReport, saveReport } from './reports'
import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownToLine, ArrowUpRight, BarChart3, Boxes, CalendarDays, Database, FlaskConical, LayoutDashboard, Megaphone, Plus, ShieldCheck, Store as StoreIcon, Upload, WalletCards } from 'lucide-react'
import { setCosts } from './costs'
import { analyze } from './engine'
import { Dashboard, Notices, ProductTable, summary } from './Dashboard'
import { demo } from './demo'
import { hasIdentity, identity, money, newStore, type Cost, type Product, type Store } from './model'
import { load, save, type State } from './storage'
import { download, excel, exportCosts, importCosts, pdf, restore } from './transfer'
import './styles.css'

const ImportView = lazy(() => import('./ImportView').then(module => ({ default: module.ImportView })))

const tabs = [
  ['dashboard', 'Ringkasan', LayoutDashboard], ['products', 'Analisis produk', BarChart3], ['ads', 'Analisis iklan', Megaphone],
  ['import', 'Impor laporan', Upload], ['costs', 'Database HPP', Boxes], ['stores', 'Manajemen toko', StoreIcon], ['data', 'Ekspor & backup', Database],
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
  const report = useMemo(() => store ? analyze(store, { from: invalidRange ? '' : from, to: invalidRange ? '' : to, basis }) : null, [store, from, to, basis, invalidRange])
  const updateTarget = demoMode ? undefined : (target?: number) => changeStore(s => ({ ...s, targetProfitPerUnit: target }))
  const updateMapping = demoMode ? undefined : (key: string, product: string) => changeStore(s => {
    const adMappings = { ...s.adMappings }
    if (product) adMappings[key] = product
    else delete adMappings[key]
    return { ...s, adMappings }
  })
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
    setState(previous => ({ stores: [...previous.stores, entry], active: entry.id }))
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
    navigate('dashboard')
  }
  const storeForm = <form className="actions" onSubmit={create}><input aria-label="Nama toko baru" placeholder="Nama toko baru" value={draft} onChange={e => setDraft(e.target.value)} required/><button className="primary" disabled={!loaded}><Plus size={16}/> Tambah toko</button></form>
  const copy = () => navigator.clipboard.writeText([context, ...stats.map(([name, value]) => `${name}  ${value}`), ...(report?.warnings ?? [])].join('\n')).then(() => notify('Ringkasan disalin.'))
  const run = (operation: () => Promise<unknown>) => { void operation().catch(err => notify(reason(err))) }
  const isAnalysis = ['dashboard', 'products', 'ads'].includes(tab)
  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => navigate('dashboard')}><span className="brand-icon"><BarChart3 size={23}/></span><span>Laporan<span>Keuntungan</span><small>Analitik seller Shopee</small></span></button>
      <div className="store-switch"><StoreIcon size={18}/><label><small>Toko aktif</small><select aria-label="Pilih toko aktif" value={demoMode ? 'demo' : active?.id ?? ''} onChange={e => {
        if (e.target.value === 'demo') return
        setState(previous => ({ ...previous, active: e.target.value }))
        if (demoMode) chooseDemo()
        setFrom(''); setTo('')
      }}><option value="" disabled>Pilih toko</option>{demoMode && <option value="demo">Toko Demo</option>}{state.stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></div>
      <nav aria-label="Navigasi utama">{tabs.map(([key, title, Icon], index) => <div key={key}>{(index === 0 || index === 3 || index === 6) && <p className="nav-label">{index === 0 ? 'ANALISIS' : index === 3 ? 'KELOLA' : 'DATA'}</p>}<button aria-current={tab === key ? 'page' : undefined} className={tab === key ? 'selected' : ''} onClick={() => navigate(key)}><Icon size={18}/>{title}</button></div>)}</nav>
      <div className="sidebar-foot"><ShieldCheck size={18}/><div><strong>Penyimpanan lokal</strong><small>Data tersimpan di browser ini</small></div></div>
    </aside>
    <main>
      <header className="top"><div><div className="breadcrumb"><span>LaporanKeuntungan</span><span> / </span>{tabs.find(t => t[0] === tab)?.[1]}</div><h1>{tab === 'dashboard' ? 'Ringkasan keuangan' : tabs.find(t => t[0] === tab)?.[1]}</h1><p>{tab === 'dashboard' ? 'Pantau penjualan, biaya, dan keuntungan toko Anda.' : store ? store.name : 'Kelola data toko dan laporan Shopee.'}</p></div>
        <div className="actions"><button onClick={chooseDemo}><FlaskConical size={16}/>{demoMode ? 'Keluar demo' : 'Lihat demo'}</button><button className="primary" onClick={() => navigate('import')}><Upload size={16}/> Impor laporan</button></div>
      </header>
      {demoMode && <p className="demo-banner"><FlaskConical size={17}/> <strong>Mode demo</strong> · Seluruh transaksi dan angka adalah data sintetis.</p>}
      {storageError && <p className="notice" role="alert">{storageError}</p>}
      {message && <p className="notice" role="status">{message} <button className="text-button" onClick={() => setMessage('')}>Tutup</button></p>}
      {store && isAnalysis && <div className="filterbar card"><div><CalendarDays size={18}/> <strong>Periode laporan</strong></div><div className="actions"><label>Dari <input aria-label="Tanggal mulai" type="date" value={from} onChange={e => setFrom(e.target.value)}/></label><label>Sampai <input aria-label="Tanggal akhir" type="date" value={to} onChange={e => setTo(e.target.value)}/></label><select aria-label="Basis tanggal" value={basis} onChange={e => setBasis(e.target.value as typeof basis)}><option value="order">Tanggal pesanan</option><option value="settlement">Tanggal pencairan</option></select><button className="text-button" onClick={() => { setFrom(''); setTo('') }}>Reset</button></div></div>}
      {invalidRange && isAnalysis && <p className="notice" role="alert">Tanggal mulai melebihi tanggal akhir. Ringkasan sementara menampilkan seluruh periode.</p>}
      {!store && tab !== 'stores' && tab !== 'data' && <section className="card empty"><span className="empty-icon"><WalletCards size={30}/></span><h2>Siapkan toko pertama Anda</h2><p>Buat toko untuk mulai mengimpor laporan dan melihat keuntungan.</p>{storeForm}<button className="text-button" onClick={chooseDemo}>Jelajahi dengan data demo <ArrowUpRight size={15}/></button></section>}
      {report && tab === 'dashboard' && <Dashboard key={store?.id} report={report} onTarget={updateTarget}/>}
      {report && (tab === 'products' || tab === 'ads') && <><Notices report={report}/><ProductTable key={`${store?.id}-${tab}`} report={report} adsOnly={tab === 'ads'} onCosts={demoMode ? undefined : updateCosts} onTarget={updateTarget} onMapping={updateMapping}/></>}
      {store && (tab === 'import' || tab === 'costs') && (demoMode ? <section className="card panel"><h3>Gunakan toko lokal untuk mengubah data</h3><div className="actions"><button onClick={chooseDemo}>Keluar demo</button>{storeForm}</div></section> : tab === 'import' ? <Suspense fallback={<p role="status">Memuat modul impor…</p>}><ImportView key={store.id} store={store} onOptions={options => changeStore(s => ({ ...s, shopee: { ...s.shopee, ...options } }))} onDelete={kind => changeStore(s => deleteReport(s, kind))} onImport={(kind, result, replace, metadata, options) => {
        if (result.errors.length || !result.rows.length) return
        changeStore(s => saveReport(s, kind, result.rows, replace, metadata, options))
        notify('Validasi laporan selesai. Periksa kartu laporan untuk jumlah baris tersimpan.')
      }}/></Suspense> : report && <Costs key={store.id} report={report} store={store} notify={notify} update={updateCosts}/>)}
      {tab === 'stores' && <><section className="card panel"><h3>Toko lokal</h3>{storeForm}<div className="scroll"><table><thead><tr><th>Nama toko</th><th>Laporan tersimpan</th><th>Aksi</th></tr></thead><tbody>{state.stores.map(s => <tr key={s.id}><td><input aria-label={`Nama toko ${s.name}`} defaultValue={s.name} onBlur={e => {
        const name = e.target.value.trim()
        if (!name) { e.target.value = s.name; return }
        if (name !== s.name) setState(previous => ({ ...previous, stores: previous.stores.map(row => row.id === s.id ? { ...row, name } : row) }))
      }}/></td><td>{s.orders.length + s.income.length + s.ads.length} baris</td><td><div className="actions"><button onClick={() => { setState(p => ({ ...p, active: s.id })); setDemo(false); setFrom(''); setTo(''); navigate('dashboard') }}>Pilih</button><button className="danger" onClick={() => {
        if (!confirm(`Hapus ${s.name} beserta laporan, HPP, dan biaya operasionalnya?`)) return
        setState(previous => { const stores = previous.stores.filter(r => r.id !== s.id); return { stores, active: previous.active === s.id ? stores[0]?.id ?? '' : previous.active } })
      }}>Hapus</button></div></td></tr>)}</tbody></table></div></section>
      {active && !demoMode && <section className="card panel"><h3>Biaya operasional · {active.name}</h3><form className="form-grid" onSubmit={e => {
        e.preventDefault()
        const form = e.currentTarget
        const fields = new FormData(form)
        const name = String(fields.get('name')).trim()
        const amount = number(String(fields.get('amount')))
        if (!name || amount === undefined) { notify('Isi nama dan nominal biaya operasional yang valid.'); return }
        const expense = { id: crypto.randomUUID(), date: String(fields.get('date')), name, amount }
        changeStore(s => ({ ...s, expenses: [...s.expenses, expense] }))
        form.reset()
      }}><label>Tanggal<input type="date" name="date" required/></label><label>Nama biaya<input name="name" required/></label><label>Nominal (Rp)<input type="number" min="0" step="1" name="amount" required/></label><button className="primary align-end">Tambah biaya</button></form><div className="scroll"><table><thead><tr><th>Tanggal</th><th>Biaya</th><th>Nominal</th><th>Aksi</th></tr></thead><tbody>{active.expenses.map(r => <tr key={r.id}><td>{r.date}</td><td>{r.name}</td><td>{money(r.amount)}</td><td><button className="danger" onClick={() => { if (confirm(`Hapus biaya ${r.name}?`)) changeStore(s => ({ ...s, expenses: s.expenses.filter(x => x.id !== r.id) })) }}>Hapus</button></td></tr>)}</tbody></table></div></section>}</>}
      {tab === 'data' && <><section className="card panel"><h3>Ekspor laporan</h3><p className="muted">{report ? context : 'Pilih toko untuk mengekspor laporan.'}</p><div className="actions"><button disabled={!report} onClick={() => report && run(() => excel(report, stats, context))}><ArrowDownToLine size={16}/> Excel</button><button disabled={!report} onClick={() => report && run(() => pdf(report, stats, context))}><ArrowDownToLine size={16}/> PDF</button><button disabled={!report} onClick={() => run(copy)}>Salin ringkasan</button></div></section>
      <section className="card panel"><h3>Backup dan restore</h3><p className="muted">Backup berisi laporan, HPP dan biaya operasional dari semua toko lokal.</p><div className="actions"><button onClick={() => download('laporan-keuntungan-backup.json', JSON.stringify({ version: 1, state }, null, 2), 'application/json')} disabled={!loaded}>Unduh backup</button><label className={`button ${loaded ? '' : 'disabled'}`}>Pulihkan backup<input type="file" hidden disabled={!loaded} accept=".json" onChange={async e => {
        const file = e.target.files?.[0]
        e.currentTarget.value = ''
        if (!file) return
        try {
          const restored = restore(JSON.parse(await file.text()))
          if (state.stores.length && !confirm('Ganti seluruh data toko lokal dengan isi backup?')) return
          setState(restored); setDemo(false); setFrom(''); setTo(''); notify('Backup dipulihkan.')
        } catch (err) { notify(reason(err)) }
      }}/></label></div></section></>}
      <footer><ShieldCheck size={15}/> Pemrosesan laporan di perangkat Anda</footer>
    </main>
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
