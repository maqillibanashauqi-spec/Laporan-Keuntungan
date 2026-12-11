import { hasIdentity, identity, type Cost, type Product, type Store } from './model'

export function resolveCost(product: Product, costs: Cost[]) {
  const compatible = costs.filter(row => !product.productId || !row.productId || row.productId === product.productId)
  const choose = (rows: Cost[]) => rows.length === 1 ? rows[0] : rows.find(row => identity(row) === identity(product))
  if (product.variationId) {
    const rows = compatible.filter(row => row.variationId === product.variationId && (!row.sku || !product.sku || row.sku === product.sku))
    if (rows.length) return choose(rows)
  }
  if (product.sku) {
    const rows = compatible.filter(row => row.sku === product.sku && (!product.variationId || !row.variationId || row.variationId === product.variationId))
    if (rows.length) return choose(rows)
  }
  return product.productId ? compatible.find(row => row.productId === product.productId && !row.sku && !row.variationId) : undefined
}

export function setCosts(costs: Cost[], updates: { product: Product; cost?: number }[]) {
  const result = new Map(costs.map(row => [identity(row), row]))
  for (const { product, cost } of updates) {
    if (!hasIdentity(product)) continue
    const { productId, sku, variationId, name, variation } = product
    const key = identity(product)
    if (cost === undefined) result.delete(key)
    else result.set(key, { productId, sku, variationId, name, variation, cost })
  }
  return [...result.values()]
}

export function costCatalog(store: Store, saleProducts: Product[]) {
  const rows = new Map<string, Product>()
  for (const product of [
    ...saleProducts, ...store.orders,
    ...store.income.flatMap(row => row.shopee?.level === 'Sku' ? [{ productId: row.shopee.productId, name: row.shopee.name }] : []),
    ...store.ads, ...store.costs,
  ]) {
    if (hasIdentity(product) && !rows.has(identity(product))) rows.set(identity(product), product)
  }
  return [...rows].map(([key, product]) => ({ key, product, resolved: resolveCost(product, store.costs) }))
}
