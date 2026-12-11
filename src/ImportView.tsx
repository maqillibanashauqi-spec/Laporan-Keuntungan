import { useMemo, useState } from 'react'
import { FileSpreadsheet, UploadCloud } from 'lucide-react'
import { canSaveReport, detect, fields, mapColumns, parseReport, readReport, type Mapping, type ParseResult } from './importer'
import { parseShopee } from './shopee'
import { labels, type Kind, type ReportImport, type ShopeeOptions, type Store } from './model'

export function ImportView({ store, onImport, onOptions, onDelete }: { store: Store; onImport: (kind: Kind, result: ParseResult, replace: boolean, metadata: ReportImport, options?: ShopeeOptions) => void; onOptions: (options: ShopeeOptions) => void; onDelete: (kind: Kind) => void }) {
  const [sheets, setSheets] = useState<Awaited<ReturnType<typeof readReport>>>([])
  const [kind, setKind] = useState<Kind>('orders')
  const [sheet, setSheet] = useState(0)
  const [header, setHeader] = useState(0)
  const [mapping, setMapping] = useState<Mapping>({})
  const [format, setFormat] = useState<'id' | 'intl'>('id')
  const [sign, setSign] = useState<1 | -1>(1)
  const [error, setError] = useState('')
  const [filename, setFilename] = useState('')
  const [statuses, setStatuses] = useState<{ name: string; text: string; period?: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [replace, setReplace] = useState(false)
  const [dragging, setDragging] = useState(false)
  const source = sheets[sheet]
  const preview = useMemo(() => source ? parseReport(kind, source, header, mapping, format, sign) : null, [kind, source, header, mapping, format, sign])
  const dates = [...new Set(preview?.rows.map(row => row.date))].sort()
  async function open(files: File[], replaceKind?: Kind) {
    if (!files.length || busy) return
    setBusy(true)
    setError('')
    setSheets([])
    setStatuses([])
    const messages: typeof statuses = []
    const importedAdPeriods = store.ads.flatMap(row => row.periodEnd ? [{ from: row.date, to: row.periodEnd }] : [])
    for (const file of files) {
      try {
        const loaded = await readReport(file)
        const native = parseShopee(loaded, file.name)
        if (native) {
          const period = native.period && `${native.period.from} s.d. ${native.period.to}`
          const overlap = !replaceKind && native.kind === 'ads' && native.period && importedAdPeriods.some(p => p.from <= native.period!.to && p.to >= native.period!.from)
          if (replaceKind && native.kind !== replaceKind) {
            messages.push({ name: file.name, text: `Jenis file berbeda dari ${labels[replaceKind]}. Data tersimpan dipertahankan.`, period })
            continue
          }
          if (canSaveReport(native.result) && !overlap) {
            if (replaceKind && store[replaceKind].length && !confirm(`Ganti seluruh laporan ${labels[replaceKind]} dengan ${file.name}?`)) continue
            onImport(native.kind, native.result, Boolean(replaceKind), { filename: file.name, rows: native.result.rows.length, ...native.period }, native.options)
            if (native.kind === 'ads' && native.period) importedAdPeriods.push(native.period)
            messages.push({ name: file.name, text: `${labels[native.kind]} · worksheet ${native.sheet} · header baris ${native.header + 1} · ${native.result.rows.length} baris lolos validasi. ${native.notes.join(' ')}`, period })
            continue
          }
          const issues = overlap ? 'Periode iklan sudah tersimpan atau tumpang tindih. Data sebelumnya dipertahankan.' : native.result.errors.slice(0, 5).join(' ')
          messages.push({ name: file.name, text: `${labels[native.kind]} · ${issues}`, period })
          continue
        } else {
          messages.push({ name: file.name, text: 'Format belum dikenali. Gunakan Pengaturan Lanjutan untuk pemetaan manual.' })
        }
        const picked = detect(loaded)
        const { sheet: selectedSheet, header: selectedHeader } = picked
        const selectedKind = replaceKind ?? picked.kind
        setReplace(Boolean(replaceKind))
        setSheets(loaded)
        setFilename(file.name)
        setKind(selectedKind)
        setSheet(selectedSheet)
        setHeader(selectedHeader)
        setMapping(mapColumns(selectedKind, loaded[selectedSheet]?.rows[selectedHeader]))
      } catch (e) {
        messages.push({ name: file.name, text: (e as Error).message })
      }
    }
    setStatuses(messages)
    setBusy(false)
  }
  function configure(nextKind: Kind, nextSheet: number, nextHeader: number) {
    setKind(nextKind)
    setSheet(nextSheet)
    setHeader(nextHeader)
    setMapping(mapColumns(nextKind, sheets[nextSheet]?.rows[nextHeader]))
    setError('')
  }
  const columns = Object.entries(fields[kind]).filter(([key]) => mapping[key] >= 0)
  return <>
    <div className="section-title"><h2>Impor laporan</h2><p>Unggah laporan Shopee untuk {store.name}. File diproses di perangkat ini.</p></div>
    <div className="import-summary">{(Object.keys(labels) as Kind[]).map(k => {
      const files = store.reportImports?.[k] ?? []
      const days = store[k].flatMap(row => [row.date, 'periodEnd' in row ? row.periodEnd ?? row.date : row.date]).sort()
      return <section className="card panel" key={k}>
        <div className="source"><FileSpreadsheet size={19}/><div><strong>{labels[k]}</strong><small>{store[k].length.toLocaleString('id-ID')} baris tersimpan · {store[k].length ? 'Valid' : 'Belum tersedia'}</small></div></div>
        {files.length ? <ul>{files.map((file, i) => <li key={i}>{file.filename} · {file.rows} baris{file.from && file.to && ` · ${file.from} s.d. ${file.to}`}</li>)}</ul>
          : days.length > 0 && <p className="muted">Impor sebelumnya · ${days[0]} s.d. ${days.at(-1)}. Nama file tidak tercatat.</p>}
        <div className="actions"><label className="button">Ganti laporan<input type="file" hidden disabled={busy} aria-label={`Ganti laporan ${labels[k]}`} accept={k === 'ads' ? '.csv,.xlsx' : '.xlsx'} onChange={e => { void open(Array.from(e.target.files ?? []), k); e.currentTarget.value = '' }}/></label>
          <button disabled={busy || !store[k].length} className="danger" onClick={() => { if (confirm(`Hapus seluruh laporan ${labels[k]} dari toko ini?`)) onDelete(k) }}>Hapus</button>
        </div>
      </section>
    })}</div>
    <label className={`drop card ${dragging ? 'drag' : ''}`} onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); void open(Array.from(e.dataTransfer.files)) }}>
      <input type="file" accept=".xlsx,.csv" multiple hidden disabled={busy} onChange={e => { void open(Array.from(e.target.files ?? [])); e.currentTarget.value = '' }} />
      <UploadCloud size={29} /><strong>{busy ? 'Membaca file…' : 'Tarik file ke sini atau pilih file'}</strong><small>Laporan XLSX dan CSV</small>
    </label>
    {statuses.length > 0 && <section className="card panel" aria-live="polite">
      <h3>Status laporan</h3>
      <ul>{statuses.map((status, i) => <li key={i}><strong>{status.name}</strong> · {status.text}{status.period && ` · ${status.period}`}</li>)}</ul>
      {new Set(statuses.flatMap(status => status.period ? [status.period] : [])).size > 1 && <p className="notice">Periode laporan berbeda. Periksa cakupan sebelum membandingkan hasil.</p>}
    </section>}
    {store.income.some(row => row.shopee) && <section className="card panel">
      <h3>Asumsi rekonsiliasi</h3>
      <div className="actions"><label className="check"><input type="checkbox" checked={Boolean(store.shopee?.estimateUnits)} onChange={e => onOptions({ estimateUnits: e.target.checked })}/> Estimasikan 1 unit per baris Sku yang belum cocok dengan laporan Pesanan</label></div>
      {Boolean(store.shopee?.adjustments?.length) && <label className="check"><input type="checkbox" checked={Boolean(store.shopee?.includeAdjustments)} onChange={e => onOptions({ includeAdjustments: e.target.checked })}/> Sertakan Adjustment yang sudah diperiksa dan belum tercatat dalam dana cair</label>}
    </section>}
    {error && <p role="status" className="notice">{error}</p>}
    {source && preview && <details className="card panel"><summary>Pengaturan Lanjutan</summary>
      <h3>{filename}</h3>
      <div className="form-grid">
        <label>Jenis laporan<select value={kind} onChange={e => configure(e.target.value as Kind, sheet, header)}>{Object.entries(labels).filter(([key]) => source.format !== 'csv' || key === 'ads').map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        <label>Worksheet<select value={sheet} onChange={e => configure(kind, Number(e.target.value), 0)}>{sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>
        <label>Baris header<input type="number" min={1} max={source.rows.length} value={header + 1} onChange={e => configure(kind, sheet, Math.max(0, Number(e.target.value) - 1))} /></label>
        <label>Format angka<select value={format} onChange={e => setFormat(e.target.value as typeof format)}><option value="id">Indonesia (1.234,56)</option><option value="intl">Internasional (1,234.56)</option></select></label>
        {kind === 'income' && <label>Tanda potongan dan refund<select value={sign} onChange={e => setSign(Number(e.target.value) as typeof sign)}><option value={1}>Potongan positif</option><option value={-1}>Potongan negatif</option></select></label>}
      </div>
      <p className="muted">{kind === 'income' ? 'Petakan total potongan aktual yang sudah mengecualikan refund, saldo iklan, dan komponen yang sudah masuk omzet. Pilih tanda yang digunakan sumber.' : kind === 'orders' ? 'Petakan subtotal per baris produk sebelum refund. Pastikan tarif, voucher, dan ongkir yang dipakai konsisten dengan laporan Penghasilan.' : 'Gunakan satu tingkat agregasi. Mencampur baris total toko dan detail produk dapat menggandakan biaya.'}</p>
      <div className="form-grid">
        {Object.entries(fields[kind]).map(([key, field]) => <label key={key}>{field.title}{field.required && ' *'}<select value={mapping[key] ?? -1} onChange={e => setMapping({ ...mapping, [key]: Number(e.target.value) })}><option value={-1}>Tidak dipetakan</option>{source.rows[header]?.map((value, index) => <option key={index} value={index}>{index + 1}. {String(value || 'Tanpa judul')}</option>)}</select></label>)}
      </div>
      <h3>Preview data ternormalisasi</h3>
      <p className="muted">{preview.rows.length} baris valid · {preview.errors.length} masalah {dates.length > 0 && `· ${dates[0]} s.d. ${dates.at(-1)}`}</p>
      {preview.errors.length > 0 && <div className="notice"><ul>{preview.errors.slice(0, 8).map((message, i) => <li key={i}>{message}</li>)}</ul></div>}
      {preview.rows.length > 0 && <div className="scroll"><table><thead><tr>{columns.map(([key, f]) => <th key={key}>{f.title}</th>)}</tr></thead><tbody>{preview.rows.slice(0, 8).map((row, i) => <tr key={i}>{columns.map(([key]) => <td key={key}>{String((row as Record<string, unknown>)[key] ?? '—')}</td>)}</tr>)}</tbody></table></div>}
      <div className="actions"><label className="check"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} /> Ganti seluruh laporan jenis ini</label><button className="primary" disabled={!canSaveReport(preview)} onClick={() => {
        if (!canSaveReport(preview)) return
        if (replace && store[kind].length && !confirm(`Ganti seluruh laporan ${labels[kind]} untuk ${store.name}?`)) return
        onImport(kind, preview, replace, { filename, rows: preview.rows.length, from: dates[0], to: dates.at(-1) })
        setSheets([])
        setReplace(false)
      }}>Simpan laporan</button></div>
    </details>}
  </>
}
