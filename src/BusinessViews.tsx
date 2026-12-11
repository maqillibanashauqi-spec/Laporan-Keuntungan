import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { dataQuality, expenseComposition, type Report, type Period } from './businessAnalysis'
import { type BusinessReportTable, type Comparison } from './businessTables'
import { money, type Expense } from './model'

const decimal = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 })
export function BusinessTable({ table, caption }: { table: BusinessReportTable; caption?: string }) {
  return <div className="scroll" tabIndex={0} aria-label={caption ?? table.name}>
    <table><thead><tr>{table.headers.map(header => <th scope="col" key={header}>{header}</th>)}</tr></thead>
      <tbody>{table.rows.map((row, i) => <tr key={i} className={row[0] === 'Semua toko' ? 'table-total' : undefined}>
        {row.map((value, j) => {
          const displayed = value === undefined ? '—' : typeof value === 'number'
            ? table.headers[j].includes('(Rp)') || row[1] === 'Rp' ? money(value) : decimal.format(value) : value
          return j === 0 ? <th scope="row" key={j}>{displayed}</th> : <td key={j} className={typeof value === 'number' || (value === undefined && /\((Rp|%|×)\)|^(Pesanan|Unit)/.test(table.headers[j])) ? 'numeric' : undefined}>{displayed}</td>
        })}
      </tr>)}
      {!table.rows.length && <tr><td colSpan={table.headers.length}>Belum ada data untuk ditampilkan.</td></tr>}</tbody>
    </table>
  </div>
}

export function BusinessReportPanel({ table }: { table: BusinessReportTable }) {
  return <section className="card panel">
    <div className="panel-heading"><h3>{table.name}</h3></div>
    {table.notes?.map((note, index) => <p className="muted" key={index}>{note}</p>)}
    <BusinessTable table={table}/>
  </section>
}

export function ReportExport({ onExport }: { onExport: (format: 'xlsx' | 'pdf') => void }) {
  return <div className="actions"><button className="primary" onClick={() => onExport('xlsx')}>Ekspor Excel</button><button onClick={() => onExport('pdf')}>Ekspor PDF</button></div>
}

export function ComparisonControls({ baseline, onChange, comparison }: {
  baseline: Period; onChange: (period: Period) => void; comparison?: Comparison
}) {
  const overlaps = comparison && comparison.current.period.from <= comparison.baseline.period.to && comparison.baseline.period.from <= comparison.current.period.to
  return <section className="card panel"><h3>Periode pembanding</h3>
    <p className="muted">Atur periode utama pada filter laporan. Jika tanggal pembanding kosong, periode sebelumnya dengan jumlah hari yang sama dipakai.</p>
    <div className="actions"><label>Dari <input aria-label="Pembanding dari" type="date" value={baseline.from} onChange={e => onChange({ ...baseline, from: e.target.value })}/></label>
      <label>Sampai <input aria-label="Pembanding sampai" type="date" value={baseline.to} onChange={e => onChange({ ...baseline, to: e.target.value })}/></label>
      <button onClick={() => onChange({ from: '', to: '' })}>Pakai periode sebelumnya</button>
    </div>
    {!comparison && <p className="notice">Pilih tanggal utama dan pembanding yang valid atau impor data penjualan.</p>}
    {overlaps && <p className="notice">Kedua periode beririsan. Transaksi di tanggal yang sama dapat masuk ke kedua kolom.</p>}
  </section>
}

export function ExpenseChart({ expenses }: { expenses: Expense[] }) {
  const data = expenseComposition(expenses)
  return <section className="card panel"><h3>Komposisi pengeluaran</h3>
    <p className="muted">Beban operasional dipisah menurut kategori. Biaya non-operasional dan pajak tampil terpisah.</p>
    {data.length ? <><div className="chart" style={{ height: Math.max(190, data.length * 32 + 25) }}>
      <ResponsiveContainer><BarChart data={data} layout="vertical" margin={{ right: 12, left: 4 }} accessibilityLayer>
        <CartesianGrid horizontal={false} strokeDasharray="4 4"/><XAxis type="number" tickFormatter={value => Intl.NumberFormat('id-ID', { notation: 'compact' }).format(value)}/>
        <YAxis dataKey="name" type="category" width={105} tick={{ fontSize: 11 }}/><Tooltip formatter={value => money(Number(value))}/>
        <Bar dataKey="value" name="Pengeluaran" fill="#208e70" radius={[0, 4, 4, 0]}/>
      </BarChart></ResponsiveContainer></div>
      <div className="legend">{data.map(row => <span key={row.name}>{row.name}<b>{money(row.value)}</b></span>)}</div></>
      : <p className="muted">Belum ada nominal beban yang tercatat untuk periode ini.</p>}
  </section>
}

export function QualityView({ report, onNavigate }: {
  report: Report; onNavigate: (tab: ReturnType<typeof dataQuality>[number]['tab']) => void
}) {
  const findings = dataQuality(report)
  return <>
    <section className="card panel">
      <h3>Temuan pada periode terpilih</h3>
      {findings.length ? <div className="quality-grid">{findings.map(finding => <article key={finding.title} className="quality-item">
        <h4>{finding.title}</h4><p>{finding.detail}</p><p className="muted">{finding.action}</p>
        <button onClick={() => onNavigate(finding.tab)}>Buka {({ import: 'Impor', costs: 'Database HPP', ads: 'Analisis Iklan', expenses: 'Biaya Operasional', reconciliation: 'Rekonsiliasi' })[finding.tab]}</button>
      </article>)}</div> : <p className="muted">Tidak ada temuan dari pemeriksaan otomatis untuk periode ini.</p>}
    </section>
    {report.warnings.length > 0 && <section className="card panel"><h3>Catatan sumber dan perhitungan</h3><ul className="quality-warnings">{report.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul></section>}
  </>
}
