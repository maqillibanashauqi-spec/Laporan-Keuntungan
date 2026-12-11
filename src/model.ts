export type Product = { productId?: string; sku?: string; variationId?: string; name?: string; variation?: string }
export type Order = Product & { order: string; date: string; quantity?: number; revenue: number; status?: string; lineId?: string; returned?: number; returnStatus?: string; parentSku?: string; originalPrice?: number; salePrice?: number; completedAt?: string }
export type Income = { order: string; date: string; fees: number; refund?: number; autoAds?: number; entryId?: string; shopee?: ShopeeIncome }
export type Ad = Product & { date: string; spend: number; attributed?: number; entryId?: string; periodEnd?: string; directGmv?: number; spendMissing?: boolean; adStatus?: string; adType?: string; adMetrics?: Record<string, number> }
export type Cost = Product & { cost: number }
export type Expense = { id: string; date: string; name: string; amount: number }
export type Rows = { orders: Order; income: Income; ads: Ad }
export type Kind = keyof Rows
export type ShopeeIncome = {
  level: 'Order' | 'Sku'; orderDate: string; gross: number; payout: number; components: Record<string, number>
  application?: string; productId?: string; name?: string
}
export type Adjustment = { date?: string; order?: string; reference?: string; name: string; amount: number; periodStart?: string; periodEnd?: string }
export type IncomeCheck = { periodStart: string; periodEnd: string; gross?: number; payout?: number }
export type ShopeeOptions = { adjustments?: Adjustment[]; checks?: IncomeCheck[]; estimateUnits?: boolean; includeAdjustments?: boolean; importNotes?: string[] }
export type ReportImport = { filename: string; rows: number; from?: string; to?: string }
export type Store = { id: string; name: string; orders: Order[]; income: Income[]; ads: Ad[]; costs: Cost[]; expenses: Expense[]; shopee?: ShopeeOptions; targetProfitPerUnit?: number; adMappings?: Record<string, string>; reportImports?: Partial<Record<Kind, ReportImport[]>> }
export const newStore = (name: string): Store => ({ id: crypto.randomUUID(), name, orders: [], income: [], ads: [], costs: [], expenses: [] })
export const identity = (p: Product) => JSON.stringify([p.productId || '', p.sku || '', p.variationId || ''])
export const hasIdentity = (p: Product) => Boolean(p.productId || p.sku || p.variationId)
export const money = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n)
export const labels = { orders: 'Pesanan', income: 'Penghasilan', ads: 'Iklan' }
export const isoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
