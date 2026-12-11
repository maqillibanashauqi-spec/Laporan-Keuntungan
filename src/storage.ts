import type { Expense, Store } from './model'
export type State = { stores: Store[]; active: string; sharedExpenses?: Expense[] }
type StoredState = State & { revision?: number }
let revision = 0
const database = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('LaporanKeuntungan', 2)
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains('app')) request.result.createObjectStore('app')
  }
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
export async function load(): Promise<State> {
  const db = await database()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('app').objectStore('app').get('state')
      request.onsuccess = () => {
        const stored = request.result as StoredState | undefined
        revision = stored?.revision ?? 0
        resolve(stored ? {
          stores: stored.stores.map(store => ({
            ...store,
            adBalances: store.adBalances ?? [],
            adTax: store.adTax ?? { rate: 11, costIncludesVat: false },
          })),
          active: stored.active,
          sharedExpenses: stored.sharedExpenses,
        } : { stores: [], active: '' })
      }
      request.onerror = () => reject(request.error)
    })
  } finally { db.close() }
}
let pending = Promise.resolve()
export function save(state: State) {
  const write = pending.catch(() => undefined).then(async () => {
    const db = await database()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('app', 'readwrite')
        const table = tx.objectStore('app')
        const request = table.get('state')
        let conflict = false
        tx.oncomplete = () => { revision++; resolve() }
        tx.onabort = () => reject(conflict ? new Error('Data lokal berubah di tab lain. Cadangkan perubahan sesi ini sebelum memuat ulang.') : tx.error)
        request.onsuccess = () => {
          conflict = ((request.result as StoredState | undefined)?.revision ?? 0) !== revision
          if (conflict) tx.abort()
          else table.put({ ...state, revision: revision + 1 }, 'state')
        }
      })
    } finally { db.close() }
  })
  pending = write
  return write
}
