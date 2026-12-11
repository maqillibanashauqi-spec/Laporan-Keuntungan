import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Info, X } from 'lucide-react'

export function usePreference<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(`laporan-keuntungan:ui:${key}`)
      return saved === null ? fallback : JSON.parse(saved) as T
    } catch { return fallback }
  })
  useEffect(() => {
    try { localStorage.setItem(`laporan-keuntungan:ui:${key}`, JSON.stringify(value)) }
    catch { /* A blocked preference write does not affect financial records. */ }
  }, [key, value])
  return [value, setValue] as const
}

export function Modal({ title, children, onDismiss, drawer = false, kind }: {
  title: string; children: ReactNode; onDismiss: () => void; drawer?: boolean; kind?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog?.open) dialog?.showModal()
    return () => { if (dialog?.open) dialog.close() }
  }, [])
  function dismiss() {
    ref.current?.close()
    onDismiss()
  }
  return <dialog ref={ref} className={`modal ${drawer ? 'drawer' : ''} ${kind ?? ''}`} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); dismiss() }}
    onClick={event => { if (event.target === event.currentTarget) dismiss() }}>
    <div className="modal-content">
      <div className="modal-heading"><h2 id={titleId}>{title}</h2><button className="icon-button" type="button" aria-label="Tutup dialog" onClick={dismiss}><X size={19}/></button></div>
      {children}
    </div>
  </dialog>
}

export function TermHelp({ label, definition }: { label: string; definition: string }) {
  const id = useId()
  return <details className="term-help">
    <summary aria-label={`Definisi ${label}`} aria-describedby={id}><Info aria-hidden="true" size={14}/></summary>
    <span className="term-tooltip" id={id}>{definition}</span>
  </details>
}

type Confirmation = { message: string; title?: string; action?: string; destructive?: boolean }
const ConfirmContext = createContext<(request: Confirmation) => Promise<boolean>>(async () => false)
export const useConfirmation = () => useContext(ConfirmContext)

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const pending = useRef<((answer: boolean) => void) | null>(null)
  const [request, setRequest] = useState<Confirmation>()
  useEffect(() => () => pending.current?.(false), [])
  function confirm(option: Confirmation) {
    if (pending.current) return Promise.resolve(false)
    return new Promise<boolean>(resolve => {
      pending.current = resolve
      setRequest(option)
    })
  }
  function answer(accepted: boolean) {
    const resolve = pending.current
    pending.current = null
    setRequest(undefined)
    resolve?.(accepted)
  }
  return <ConfirmContext.Provider value={confirm}>
    {children}
    {request && <Modal title={request.title ?? 'Konfirmasi tindakan'} onDismiss={() => answer(false)}>
      <p className="modal-description">{request.message}</p>
      <div className="modal-actions"><button onClick={event => { event.currentTarget.closest('dialog')?.close(); answer(false) }}>Batal</button>
        <button className={request.destructive ? 'danger-button' : 'primary'} onClick={event => { event.currentTarget.closest('dialog')?.close(); answer(true) }}>{request.action ?? 'Lanjutkan'}</button></div>
    </Modal>}
  </ConfirmContext.Provider>
}
