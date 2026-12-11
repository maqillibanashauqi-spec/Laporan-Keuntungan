import { useMemo, useState } from 'react'
import { FileSpreadsheet, UploadCloud } from 'lucide-react'
import { canSaveReport, detect, fields, mapColumns, parseReport, readReport, type Mapping, type ParseResult } from './importer'
import { useConfirmation } from './ui'
import { parseShopee } from './shopee'
import { deleteReport, importReport, restoreAdReport, restoreLegacyAds, type ImportChoice } from './reports'
import { labels, type Kind, type ReportImport, type ShopeeOptions, type Store } from './model'

export function ImportView({ store, onSave, onOptions }: {
  store: Store; onSave: (next: Store) => void; onOptions: (options: ShopeeOptions) => void
}) {
  const confirm = useConfirmation()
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
  const [replace, setReplace] = useState<ImportChoice>({})
  const [queued, setQueued] = useState<{ file: File; kind?: Kind; choice: ImportChoice }[]>([])
  const [dragging, setDragging] = useState(false)
  const source = sheets[sheet]
  const preview = useMemo(() => source ? parseReport(kind, source, header, mapping, format, sign) : null, [kind, source, header, mapping, format, sign])
  const dates = [...new Set(preview?.rows.map(row => row.date))].sort()
  async function commit(current: Store, kind: Kind, result: ParseResult, metadata: ReportImport, choice: ImportChoice, options?: ShopeeOptions) {
    let imported = importReport(current, kind, result.rows, metadata, options, choice)
    if (imported.blocked === 'ads') {
      const sources = [...(imported.overlapping ?? []), ...(imported.legacyOverlap ? ['data impor lama'] : [])].join(', ')
      if (await confirm({ title: 'Periode iklan tumpang tindih', message: `Laporan baru berbenturan dengan ${sources}. Memakai laporan baru akan menonaktifkan sumber yang bentrok.`, action: 'Pakai laporan baru' })) {
        imported = importReport(current, kind, result.rows, metadata, options, { ...choice, preferIncomingAds: true })
      }
    }
    const { counts } = imported
    const overlap = (current.reportImports?.[kind] ?? []).some(item => item.from && item.to && metadata.from && metadata.to &&
      item.from <= metadata.to && metadata.from <= item.to)
    const text = [
      `${counts.added} baru · ${counts.duplicates} duplikat · ${counts.updated} diperbarui · ${counts.failed} gagal dibaca`,
      overlap ? 'Cakupan beririsan dengan laporan tersimpan.' : '',
      imported.blocked === 'identity' ? `${counts.conflicts} baris berkonflik. Pilih Ganti pada laporan sumber setelah memeriksa ID baris.` : '',
      imported.blocked === 'ads' ? 'Laporan iklan lama dipertahankan.' : '',
    ].filter(Boolean).join(' ')
    return { next: imported.store, text, accepted: !imported.blocked }
  }

  function configureFile(loaded: Awaited<ReturnType<typeof readReport>>, file: File, expected: Kind | undefined, choice: ImportChoice) {
    const picked = detect(loaded)
    const selectedKind = expected ?? picked.kind
    setReplace(choice)
    setSheets(loaded)
    setFilename(file.name)
    setKind(selectedKind)
    setSheet(picked.sheet)
    setHeader(picked.header)
    setMapping(mapColumns(selectedKind, loaded[picked.sheet]?.rows[picked.header]))
  }
  async function open(files: File[], expected?: Kind, choice: ImportChoice = {}) {
    if (!files.length || busy) return
    setBusy(true)
    setError('')
    setSheets([])
    const messages: typeof statuses = []
    let working = store
    const manual: typeof queued = []
    for (const file of files) {
      try {
        const loaded = await readReport(file)
        const native = parseShopee(loaded, file.name)
        if (!native) {
          manual.push({ file, kind: expected, choice })
          messages.push({ name: file.name, text: 'Format memerlukan pemetaan manual di Pengaturan Lanjutan.' })
          continue
        }
        const period = native.period && `${native.period.from} s.d. ${native.period.to}`
        if (expected && native.kind !== expected) {
          messages.push({ name: file.name, text: `Jenis file berbeda dari ${labels[expected]}. Data tersimpan dipertahankan.`, period })
          continue
        }
        if (!canSaveReport(native.result)) {
          const failures = native.result.errors.filter(issue => /^Baris \d+/.test(issue)).length
          messages.push({ name: file.name, text: `0 baru · 0 duplikat · 0 diperbarui · ${failures} baris gagal dibaca. ${native.result.errors.slice(0, 5).join(' ')}`, period })
          continue
        }
        if ((choice.id || choice.replace) && !await confirm({ title: 'Ganti laporan?', message: `Gunakan ${file.name} untuk mengganti ${choice.id ? 'laporan yang dipilih' : `seluruh laporan ${labels[native.kind]}`}?`, action: 'Ganti laporan', destructive: true })) continue
        const outcome = await commit(working, native.kind, native.result, { filename: file.name, rows: native.result.rows.length, ...native.period }, choice, native.options)
        working = outcome.next
        messages.push({ name: file.name, text: `${outcome.text} ${native.notes.join(' ')}`, period })
      } catch (e) {
        messages.push({ name: file.name, text: `File gagal dibaca. ${(e as Error).message}` })
      }
    }
    if (working !== store) onSave(working)
    setStatuses(messages)
    setQueued(manual)
    if (manual[0]) {
      const item = manual[0]
      try { configureFile(await readReport(item.file), item.file, item.kind, item.choice) }
      catch (err) { setError((err as Error).message) }
    }
    setBusy(false)
  }
  async function advance() {
    const remaining = queued.slice(1)
    setQueued(remaining)
    setSheets([])
    const next = remaining[0]
    if (!next) return
    setBusy(true)
    try { configureFile(await readReport(next.file), next.file, next.kind, next.choice) }
    catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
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
      const files = store.importArchive ? store.importArchive.baseline.history?.[k] ?? [] : store.reportImports?.[k] ?? []
    const batches = store.importArchive?.batches.filter(batch => batch.kind === k) ?? []
      const rows = k === 'balance' ? store.adBalances ?? [] : k === 'orders' ? store.orders : k === 'income' ? store.income : store.ads
      const days = rows.flatMap(row => [row.date, 'periodEnd' in row ? row.periodEnd ?? row.date : row.date]).sort()
      return <section className="card panel" key={k}>
        <div className="source"><FileSpreadsheet size={19}/><div><strong>{labels[k]}</strong><small>{rows.length.toLocaleString('id-ID')} baris tersimpan · {rows.length ? 'Valid' : 'Belum tersedia'}</small></div></div>
        {files.length ? <ul>{files.map((file, i) => <li key={i}>{file.filename} · {file.rows} baris{file.from && file.to && ` · ${file.from} s.d. ${file.to}`}</li>)}</ul>
          : days.length > 0 && !batches.length && <p className="muted">Impor sebelumnya · ${days[0]} s.d. ${days.at(-1)}. Nama file tidak tercatat.</p>}
        {batches.map(({ info, excluded }) => <div className="report-history" key={info.id}>
          <strong>{info.filename}</strong><p className="muted">{info.from} s.d. {info.to} · {info.rows} baris · {excluded ? 'Tidak digunakan' : 'Digunakan'}</p>
          {info.importedAt && <p className="muted">Diimpor {new Date(info.importedAt).toLocaleString('id-ID')}</p>}
          {info.counts && <p className="muted">{info.counts.added} baru · {info.counts.duplicates} duplikat · {info.counts.updated} diperbarui · {info.counts.failed} gagal</p>}
          <div className="actions">
            {excluded && <button disabled={busy} onClick={async () => {
              if (await confirm({ title: 'Pakai kembali laporan?', message: 'Laporan iklan aktif yang tumpang tindih akan dinonaktifkan.', action: 'Pakai laporan' })) onSave(restoreAdReport(store, info.id))
            }}>Gunakan laporan</button>}
            <label className="button">Ganti<input type="file" hidden disabled={busy} aria-label={`Ganti ${info.filename}`} accept={k === 'ads' || k === 'balance' ? '.csv,.xlsx' : '.xlsx'} onChange={e => {
              void open(Array.from(e.target.files ?? []), k, { id: info.id }); e.currentTarget.value = ''
            }}/></label>
            <button className="danger" disabled={busy} onClick={async () => { if (await confirm({ title: 'Hapus laporan?', message: `Hapus ${info.filename} dari toko ini?`, action: 'Hapus laporan', destructive: true })) onSave(deleteReport(store, k, info.id)) }}>Hapus</button>
          </div>
        </div>)}
        {k === 'ads' && Boolean(store.importArchive?.ignoredLegacyAds?.length) && <button disabled={busy} onClick={async () => {
          if (await confirm({ title: 'Pakai kembali data lama?', message: 'Berkas iklan aktif yang tumpang tindih akan dinonaktifkan.', action: 'Pakai data lama' })) onSave(restoreLegacyAds(store))
        }}>Gunakan kembali data iklan lama</button>}
        {files.length > 0 && <p className="muted">Laporan lama tersimpan sebagai satu koleksi tanpa kepemilikan baris per file.</p>}
        <div className="actions"><label className="button">Ganti seluruh jenis<input type="file" hidden disabled={busy} aria-label={`Ganti laporan ${labels[k]}`} accept={k === 'ads' || k === 'balance' ? '.csv,.xlsx' : '.xlsx'} onChange={e => { void open(Array.from(e.target.files ?? []), k, { replace: true }); e.currentTarget.value = '' }}/></label>
          <button disabled={busy || !rows.length} className="danger" onClick={async () => { if (await confirm({ title: 'Hapus seluruh jenis laporan?', message: `Hapus seluruh laporan ${labels[k]} dari toko ini?`, action: 'Hapus laporan', destructive: true })) onSave(deleteReport(store, k)) }}>Hapus</button>
        </div>
      </section>
    })}</div>
    <label className={`drop card ${dragging ? 'drag' : ''}`} onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); void open(Array.from(e.dataTransfer.files)) }}>
      <input id="upload-reports" type="file" accept=".xlsx,.csv" multiple hidden disabled={busy} onChange={e => { void open(Array.from(e.target.files ?? [])); e.currentTarget.value = '' }} />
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
      <h3>{filename}</h3>{queued.length > 1 && <p className="muted">{queued.length - 1} laporan lain menunggu pemetaan.</p>}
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
      <div className="actions">{!replace.id && <label className="check"><input type="checkbox" checked={Boolean(replace.replace)} onChange={e => setReplace({ replace: e.target.checked })} /> Ganti seluruh laporan jenis ini</label>}
        <button className="primary" disabled={busy || !canSaveReport(preview)} onClick={async () => {
          if (busy || !canSaveReport(preview)) return
          setBusy(true)
          try {
            if ((replace.replace || replace.id) && !await confirm({ title: 'Ganti laporan?', message: `Ganti laporan ${labels[kind]} yang dipilih?`, action: 'Ganti laporan', destructive: true })) return
            const outcome = await commit(store, kind, preview, { filename, rows: preview.rows.length, from: dates[0], to: dates.at(-1) }, replace)
            if (outcome.next !== store) onSave(outcome.next)
            setStatuses(previous => [...previous, { name: filename, text: outcome.text }])
            if (outcome.accepted) await advance()
          } finally { setBusy(false) }
        }}>Simpan laporan</button><button disabled={busy} onClick={() => void advance()}>Lewati file</button>
      </div>
    </details>}
  </>
}
