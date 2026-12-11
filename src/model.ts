export type Product = { productId?: string; sku?: string; variationId?: string; name?: string; variation?: string }
export type Order = Product & { order: string; date: string; quantity?: number; revenue: number; status?: string; lineId?: string; returned?: number; restocked?: number; returnStatus?: string; parentSku?: string; originalPrice?: number; salePrice?: number; completedAt?: string }
export type Income = { order: string; date: string; fees: number; refund?: number; autoAds?: number; entryId?: string; shopee?: ShopeeIncome }
export type Ad = Product & { date: string; spend: number; attributed?: number; entryId?: string; periodEnd?: string; directGmv?: number; spendMissing?: boolean; adStatus?: string; adType?: string; adMetrics?: Record<string, number> }
export type AdBalanceKind = 'topup_manual' | 'topup_auto' | 'topup_income' | 'free_roas' | 'bonus' | 'ad_spend' | 'refund' | 'other'
export type AdBalance = {
  date: string; kind: AdBalanceKind; amount: number; description?: string; balanceBefore?: number; balanceAfter?: number
  entryId?: string; periodEnd?: string
}
export type AdTaxSetting = {
  rate?: number; costIncludesVat: boolean; actualVat?: number
}
export type Cost = Product & { cost: number }
export const expenseCategories = ['Gaji karyawan', 'Biaya jahit', 'Biaya sablon', 'Bahan baku', 'Packing', 'Listrik', 'Internet', 'Sewa tempat', 'Transportasi', 'Perawatan mesin', 'Peralatan', 'Langganan aplikasi', 'Biaya lainnya'] as const
export const expenseClasses = {
  hpp: 'Sudah termasuk HPP', operating: 'Biaya operasional tambahan', inventory: 'Pembelian persediaan',
  asset: 'Pembelian aset', nonOperating: 'Pengeluaran non-operasional',
} as const
export type ExpenseClass = keyof typeof expenseClasses
export type Expense = {
  id: string; date: string; name: string; amount: number; category?: typeof expenseCategories[number]
  classification?: ExpenseClass; type?: 'fixed' | 'variable'; status?: 'paid' | 'unpaid'; note?: string; tax?: boolean
  recurring?: boolean; recurrenceId?: string; recurrenceMonth?: string; sharedWith?: string[]
}
export type Rows = { orders: Order; income: Income; ads: Ad; balance: AdBalance }
export type Kind = keyof Rows
export type ShopeeIncome = {
  level: 'Order' | 'Sku'; orderDate: string; gross: number; payout: number; components: Record<string, number>
  application?: string; productId?: string; name?: string; sku?: string; variationId?: string; variation?: string; lineId?: string
}
export type Adjustment = { date?: string; order?: string; reference?: string; name: string; amount: number; periodStart?: string; periodEnd?: string }
export type IncomeCheck = { periodStart: string; periodEnd: string; gross?: number; payout?: number }
export type SupportingCheck = { worksheet: 'Seller Fee' | 'Shipping Fee Discrepancy'; periodStart?: string; periodEnd?: string; amount?: number }
export type ShopeeOptions = { supportingChecks?: SupportingCheck[]; adjustments?: Adjustment[]; checks?: IncomeCheck[]; estimateUnits?: boolean; includeAdjustments?: boolean; importNotes?: string[] }
export type ImportCounts = { added: number; duplicates: number; updated: number; failed: number; conflicts: number }
export type ReportImport = { filename: string; rows: number; from?: string; to?: string; id?: string; importedAt?: string; counts?: ImportCounts }
export type ReportBatch = { kind: Kind; info: ReportImport & { id: string }; rows: Rows[Kind][]; options?: ShopeeOptions; excluded?: boolean }
export type ImportArchive = {
  baseline: { rows: { [K in Kind]: Rows[K][] }; history?: Store['reportImports']; options?: ShopeeOptions }
  batches: ReportBatch[]
  ignoredLegacyAds?: string[]
}
export type Store = {
  id: string; name: string; orders: Order[]; income: Income[]; ads: Ad[]; adBalances?: AdBalance[]; costs: Cost[]
  expenses: Expense[]; shopee?: ShopeeOptions; adTax?: AdTaxSetting; targetProfitPerUnit?: number
  operatingExpenseConfirmedPeriods?: { from: string; to: string }[]
  adMappings?: Record<string, string>; reportImports?: Partial<Record<Kind, ReportImport[]>>
  importArchive?: ImportArchive
}
export const newStore = (name: string): Store => ({ id: crypto.randomUUID(), name, orders: [], income: [], ads: [], adBalances: [], costs: [], expenses: [] })
export const identity = (p: Product) => JSON.stringify([p.productId || '', p.sku || '', p.variationId || ''])
export const hasIdentity = (p: Product) => Boolean(p.productId || p.sku || p.variationId)
export const money = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n)
export const labels = { orders: 'Pesanan', income: 'Penghasilan', ads: 'Iklan', balance: 'Riwayat Saldo Iklan' }
export const isoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
