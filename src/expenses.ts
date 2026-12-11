import type { Expense } from './model'

export function sharedExpensesFor(rows: Expense[], storeId: string) {
  return [...new Map(rows.map(row => [row.id, row])).values()].flatMap(row => {
    const participants = row.sharedWith ?? []
    const index = participants.indexOf(storeId)
    if (index < 0) return []
    const amount = Math.floor(row.amount / participants.length) + Number(index < row.amount % participants.length)
    return [{ ...row, amount }]
  })
}

export function expenseTotals(rows: Expense[]) {
  let operating = 0
  let nonOperating = 0
  let tax = 0
  let operatingKnown = false
  for (const entry of rows) {
    const classification = entry.classification ?? 'operating'
    if (classification === 'operating') {
      operatingKnown = true
      operating += entry.amount
    }
    if (classification === 'nonOperating') {
      if (entry.tax) tax += entry.amount
      else nonOperating += entry.amount
    }
  }
  return { operating, nonOperating, tax, operatingKnown }
}

export function nextRecurringExpense(source: Expense, month: string, all: Expense[]) {
  if (!source.recurring || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month <= source.date.slice(0, 7)) return undefined
  if (all.some(row => row.recurrenceId === source.id && row.recurrenceMonth === month)) return undefined
  const [year, calendarMonth] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, calendarMonth, 0)).getUTCDate()
  const day = Math.min(Number(source.date.slice(-2)), lastDay)
  return {
    ...source, id: crypto.randomUUID(), date: `${month}-${String(day).padStart(2, '0')}`,
    recurring: false, status: undefined, recurrenceId: source.id, recurrenceMonth: month,
  }
}
