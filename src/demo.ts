import type { Store } from './model'
const catalog = [
  { name: 'Tumbler Terra 600 ml', productId: '10021', sku: 'TR-600', variation: 'Sage', variationId: '01', revenue: 89000, cost: 32500 },
  { name: 'Tas Kanvas Harian', productId: '10022', sku: 'TK-H01', variation: 'Natural', variationId: '01', revenue: 125000, cost: 54000 },
  { name: 'Set Gelas Kaca', productId: '10023', sku: 'GK-SET', variation: 'Amber', variationId: '02', revenue: 109000, cost: 48500 },
  { name: 'Kotak Penyimpanan', productId: '10024', sku: 'KP-M01', variation: 'Medium', variationId: '01', revenue: 69000, cost: 28000 },
]
export const demo: Store = { id: 'demo', name: 'Toko Demo', orders: [], income: [], ads: [], adBalances: [], costs: catalog.map(({ name, productId, sku, variation, variationId, cost }) => ({ name, productId, sku, variation, variationId, cost })), expenses: [{ id: 'demo-expense', date: '2026-05-20', name: 'Perlengkapan kemasan', amount: 450000 }] }
for (let i = 0; i < 61; i++) {
  const month = i < 30 ? '04' : '05'
  const day = i < 30 ? i + 1 : i - 29
  const date = `2026-${month}-${String(day).padStart(2, '0')}`
  for (let j = 0; j < 3 + (i % 5); j++) {
    const { cost, ...product } = catalog[(i + j) % catalog.length]
    const quantity = 1 + (i * 7 + j * 3) % 3
    const revenue = quantity * product.revenue
    const order = `DEMO-${i}-${j}`
    demo.orders.push({ ...product, date, order, quantity, revenue })
    demo.income.push({ order, date, fees: Math.round(revenue * (0.075 + cost / 1e6)), entryId: order })
  }
  demo.ads.push({ date, ...catalog[i % catalog.length], spend: 33000 + (i % 8) * 5200, attributed: 155000 + (i % 5) * 65000 })
}
