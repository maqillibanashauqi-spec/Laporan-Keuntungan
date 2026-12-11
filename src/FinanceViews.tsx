import { useState, type FormEvent } from 'react'
import { BusinessTable } from './BusinessViews'
import { profitLossTable, reconciliationTable } from './businessTables'
import { useConfirmation } from './ui'
import { Notices } from './Dashboard'
import { nextRecurringExpense } from './expenses'
import type { analyze } from './engine'
import { expenseCategories, expenseClasses, isoDate, money, type Expense, type Store } from './model'

type Report = ReturnType<typeof analyze>
type ExpenseRecord = { expense: Expense; owner: string }
const shared = 'shared'
const classificationHint = 'Biaya yang sudah masuk HPP, persediaan, dan pembelian aset tidak mengurangi laba rugi saat pencatatan. Pembelian aset tidak otomatis menjadi penyusutan.'

export function ExpensesView({ store, stores, sharedRows, onSave, onDelete, onConfirmZero }: {
  store: Store; stores: Store[]; sharedRows: Expense[]
  onSave: (row: ExpenseRecord, previous?: ExpenseRecord) => void
  onDelete: (row: ExpenseRecord) => void
  onConfirmZero?: (from: string, to: string) => void
}) {
  const confirm = useConfirmation()
  const [editing, setEditing] = useState<ExpenseRecord>()
  const [scope, setScope] = useState(store.id)
  const [classification, setClassification] = useState<Expense['classification']>('operating')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [month, setMonth] = useState('')
  const [error, setError] = useState('')
  const [formVersion, setFormVersion] = useState(0)
  const allRows = [...stores.flatMap(s => s.expenses), ...sharedRows]
  const rows = [
    ...store.expenses.map(expense => ({ expense, owner: store.id })),
    ...sharedRows.filter(row => row.sharedWith?.includes(store.id)).map(expense => ({ expense, owner: shared })),
  ].filter(({ expense, owner }) => (!filter || filter === (expense.classification ?? 'operating')) &&
    (!categoryFilter || categoryFilter === (expense.category ?? 'Biaya lainnya')) &&
    (!from || expense.date >= from) && (!to || expense.date <= to) &&
    [expense.name, expense.note, expense.category, owner === shared ? 'bersama' : store.name].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => b.expense.date.localeCompare(a.expense.date))
  function clear() {
    setEditing(undefined); setScope(store.id); setClassification('operating'); setError(''); setFormVersion(version => version + 1)
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    const date = String(data.get('date') ?? '')
    const amountText = String(data.get('amount') ?? '')
    const amount = Number(amountText)
    const sharedWith = scope === shared ? data.getAll('participants').map(String) : undefined
    if (!name || !isoDate(date) || !/^\d+$/.test(amountText) || !Number.isSafeInteger(amount) || sharedWith?.length === 0) {
      setError('Isi nama, tanggal, nominal Rupiah bulat, dan toko peserta untuk biaya bersama.'); return
    }
    const previous = editing?.expense
    const category = expenseCategories.find(item => item === data.get('category'))
    const status = data.get('status')
    const expense: Expense = {
      ...previous, id: previous?.id ?? crypto.randomUUID(), name, date, amount, category, classification,
      type: data.get('type') === 'fixed' ? 'fixed' : 'variable', note: String(data.get('note') ?? '').trim(),
      status: status === 'paid' || status === 'unpaid' ? status : undefined, sharedWith,
      tax: classification === 'nonOperating' && data.get('tax') === 'on',
      recurring: !previous?.recurrenceId && data.get('recurring') === 'on',
    }
    onSave({ expense, owner: scope }, editing)
    clear()
  }
  const edit = editing?.expense
  return <>
    {onConfirmZero && <section className="card panel">
      <h3>Konfirmasi biaya operasional Rp0</h3>
      <p className="muted">Gunakan konfirmasi ini hanya jika tidak ada biaya operasional tambahan untuk periode tertentu. Tidak ada transaksi pengeluaran palsu yang dibuat.</p>
      <div className="actions">
        <label>Dari periode<input aria-label="Konfirmasi biaya nol dari" type="date" value={from} onChange={e => setFrom(e.target.value)}/></label>
        <label>Sampai periode<input aria-label="Konfirmasi biaya nol sampai" type="date" value={to} onChange={e => setTo(e.target.value)}/></label>
        <button className="primary" disabled={!from || !to || from > to} onClick={() => onConfirmZero(from, to)}>Konfirmasi Rp0 untuk periode</button>
      </div>
    </section>}
    <section className="card panel">
      <h3>{edit ? 'Edit pengeluaran' : 'Catat pengeluaran'}</h3>
      <p className="muted" title={classificationHint}>{classificationHint} Biaya bersama dibagi rata dalam Rupiah bulat ke toko yang dipilih.</p>
      <form className="form-grid" key={formVersion} onSubmit={submit}>
        <label>Tanggal<input type="date" name="date" required defaultValue={edit?.date}/></label>
        <label>Nama pengeluaran<input name="name" required defaultValue={edit?.name}/></label>
        <label>Kategori<select name="category" defaultValue={edit?.category ?? 'Biaya lainnya'}>{expenseCategories.map(item => <option key={item}>{item}</option>)}</select></label>
        <label>Nominal (Rp)<input name="amount" type="number" min={0} step={1} required defaultValue={edit?.amount}/></label>
        <label>Toko terkait<select value={scope} onChange={e => setScope(e.target.value)}>{stores.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}<option value={shared}>Biaya bersama</option></select></label>
        <label>Jenis biaya<select name="type" defaultValue={edit?.type ?? 'variable'}><option value="variable">Variabel</option><option value="fixed">Tetap</option></select></label>
        <label title={classificationHint}>Klasifikasi<select value={classification} onChange={e => setClassification(e.target.value as Expense['classification'])}>{Object.entries(expenseClasses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Status pembayaran<select name="status" defaultValue={edit?.status ?? ''}><option value="">Tidak dicatat</option><option value="paid">Sudah dibayar</option><option value="unpaid">Belum dibayar</option></select></label>
        <label>Catatan<textarea name="note" rows={2} defaultValue={edit?.note}/></label>
        {scope === shared && <fieldset className="expense-stores"><legend>Toko peserta</legend>{stores.map(item => <label className="check" key={item.id}><input name="participants" type="checkbox" value={item.id} defaultChecked={edit?.sharedWith?.includes(item.id) ?? true}/>{item.name}</label>)}</fieldset>}
        {classification === 'nonOperating' && <label className="check"><input type="checkbox" name="tax" defaultChecked={edit?.tax}/> Pajak usaha</label>}
        {!edit?.recurrenceId && <label className="check"><input type="checkbox" name="recurring" defaultChecked={edit?.recurring}/> Jadikan sumber biaya rutin bulanan</label>}
        <div className="actions"><button className="primary">Simpan pengeluaran</button>{edit && <button type="button" onClick={clear}>Batal edit</button>}</div>
      </form>
      {scope === shared && <p className="muted">Setiap toko menerima bagiannya saja di laporan laba rugi dan Ringkasan.</p>}
      {error && <p className="notice" role="status">{error}</p>}
    </section>
    <section className="card panel">
      <div className="panel-heading"><div><h3>Pengeluaran {store.name}</h3><p>{rows.length} hasil · Status pembayaran dicatat untuk pelacakan. Laporan memakai tanggal pencatatan.</p></div></div>
      <div className="actions">
        <input aria-label="Cari pengeluaran" placeholder="Cari nama atau catatan…" value={query} onChange={e => setQuery(e.target.value)}/>
        <select aria-label="Filter klasifikasi" value={filter} onChange={e => setFilter(e.target.value)}><option value="">Semua klasifikasi</option>{Object.entries(expenseClasses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        <select aria-label="Filter kategori" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}><option value="">Semua kategori</option>{expenseCategories.map(item => <option key={item}>{item}</option>)}</select>
        <label>Dari <input aria-label="Mulai pengeluaran" type="date" value={from} onChange={e => setFrom(e.target.value)}/></label>
        <label>Sampai <input aria-label="Akhir pengeluaran" type="date" value={to} onChange={e => setTo(e.target.value)}/></label>
        <label>Bulan biaya rutin <input type="month" value={month} onChange={e => setMonth(e.target.value)}/></label>
      </div>
      <div className="scroll"><table><thead><tr><th>Tanggal</th><th>Pengeluaran</th><th>Kategori</th><th>Klasifikasi</th><th>Toko</th><th className="numeric">Nominal</th><th>Pembayaran</th><th>Aksi</th></tr></thead><tbody>
        {rows.map(record => {
          const { expense, owner } = record
          const eligible = expense.recurring && month > expense.date.slice(0, 7) &&
            !allRows.some(row => row.recurrenceId === expense.id && row.recurrenceMonth === month)
          return <tr key={expense.id}><td>{expense.date}</td><td><strong>{expense.name}</strong>{expense.note && <div className="muted" title={expense.note}>{expense.note.slice(0, 45)}</div>}</td>
            <td>{expense.category ?? 'Biaya lainnya'}</td><td>{expense.tax ? 'Pajak usaha' : expenseClasses[expense.classification ?? 'operating']} · {expense.type === 'fixed' ? 'Tetap' : expense.type === 'variable' ? 'Variabel' : '—'}</td>
            <td>{owner === shared ? 'Bersama' : store.name}</td><td className="numeric">{money(expense.amount)}</td><td>{expense.status === 'paid' ? 'Lunas' : expense.status === 'unpaid' ? 'Belum dibayar' : '—'}</td>
            <td><div className="actions"><button onClick={() => {
              setEditing(record); setScope(owner); setClassification(expense.classification ?? 'operating'); setFormVersion(version => version + 1)
            }}>Edit</button><button className="danger" onClick={async () => { if (await confirm({ title: 'Hapus pengeluaran?', message: `Hapus ${expense.name} dari catatan biaya?`, action: 'Hapus pengeluaran', destructive: true })) { onDelete(record); if (editing?.expense.id === expense.id) clear() } }}>Hapus</button>
              {expense.recurring && <button disabled={!eligible} onClick={async () => {
                const entry = nextRecurringExpense(expense, month, allRows)
                if (entry && await confirm({ title: 'Catat biaya rutin?', message: `Catat ${expense.name} sebesar ${money(expense.amount)} untuk ${month}?`, action: 'Catat biaya' })) onSave({ expense: entry, owner })
              }}>Catat biaya rutin</button>}
            </div></td></tr>
        })}
        {!rows.length && <tr><td colSpan={8}>Belum ada pengeluaran yang sesuai.</td></tr>}
      </tbody></table></div>
    </section>
  </>
}

export function ProfitLossView({ report }: { report: Report }) {
  const table = profitLossTable(report)
  const boundaries = [
    ['Pendapatan penjualan', 'Penjualan bersih', true],
    ['Harga pokok penjualan', 'Laba kotor', false],
    ['Biaya dan penyesuaian operasional', 'Laba operasional', true],
    ['Non-operasional dan pajak', 'Laba bersih', false],
  ] as const
  let index = 0
  const parts = boundaries.flatMap(([title, label, open]) => {
    const end = table.rows.findIndex(row => row[0] === label)
    if (end < index) return []
    const items = table.rows.slice(index, end)
    index = end + 1
    return [{ title, items, subtotal: table.rows[end], open }]
  })
  function line([name, amount, status]: (typeof table.rows)[number], subtotal = false) {
    return <div className={`statement-line ${subtotal ? 'subtotal' : ''} ${name === 'Laba bersih' ? 'statement-final' : ''}`} key={name}>
      <span>{name}</span><span className={`badge ${status === 'Estimasi' ? 'neutral' : status === 'Belum tersedia' ? 'badge-muted' : ''}`}>{status}</span>
      <b className="numeric">{typeof amount === 'number' ? money(amount) : '—'}</b>
    </div>
  }
  return <>
    <section className="card panel statement">
      <div className="panel-heading"><div><h2>Laporan periode terpilih</h2><p>Nominal berdasarkan data toko dan periode pada filter.</p></div></div>
      {!report.expenseKnown && <p className="notice">Biaya operasional belum dicatat. Laba bersih belum dapat ditetapkan.</p>}
      {parts.map(part => <div className="statement-section" key={part.title}>
        <details open={part.open}><summary>{part.title}</summary>
          {part.items.map(row => line(row))}
        </details>
        {line(part.subtotal, true)}
      </div>)}
      <details className="source-note"><summary>Definisi komponen laporan</summary>
        <p className="muted">Diskon seller berpindah dari potongan marketplace bila dikenali di sumber. HPP dikoreksi untuk unit yang tercatat kembali ke stok. Pajak dan biaya non-operasional hanya masuk jika dicatat.</p>
      </details>
    </section>
    <Notices report={report}/>
  </>
}

export function ReconciliationView({ report }: { report: Report }) {
  const table = reconciliationTable(report)
  return <>
    <section className="card panel"><h3>Pembanding sumber Shopee</h3>
      <p className="muted">Untuk Summary dan Adjustment, selisih adalah perhitungan dikurangi sumber. Untuk perbandingan Order dan Sku, selisih adalah Order dikurangi Sku.</p>
      <BusinessTable table={table}/>
    </section>
    <Notices report={report}/>
  </>
}
