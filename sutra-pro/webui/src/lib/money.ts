const inDollars = (usd: number, decimals: number): string => `$${usd.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: 2 })}`
const underACent = (usd: number): boolean => usd > 0 && usd < 0.01

/** What something cost, in a sentence or a fact: "$0.00", "less than one cent", "$6.40", "$1,234.50". */
export const money = (usd: number): string => (underACent(usd) ? 'less than one cent' : inDollars(usd, 2))

/** The same where there is only room for a number, as in a column: "<$0.01". */
export const moneyCell = (usd: number): string => (underACent(usd) ? '<$0.01' : inDollars(usd, 2))

/** A budget or a limit: "$30", "$1,200", "$12.50". */
export function moneyLimit(usd: number): string {
  const n = Math.round(usd * 100) / 100
  return inDollars(n, Number.isInteger(n) ? 0 : 2)
}

/** Tokens in a column or a row of facts: "840", "41k", "1.8M". */
export const tokens = (n: number): string => (n < 1000 ? String(Math.round(n)) : n < 999_500 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(1)}M`)

/** Tokens in a sentence: "38.2 million tokens", "640 thousand tokens", "812 tokens". */
export function tokenWords(n: number | null): string {
  if (n === null) return 'not known'
  const part = (x: number): string => x.toLocaleString('en-US', { maximumFractionDigits: x < 100 ? 1 : 0 })
  return n >= 999_500 ? `${part(n / 1_000_000)} million tokens` : n >= 10_000 ? `${part(Math.round(n / 1000))} thousand tokens` : `${n.toLocaleString('en-US')} tokens`
}
