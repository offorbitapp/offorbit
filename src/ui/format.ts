import { formatUnits, parseUnits } from 'viem'

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
const SUB = '₀₁₂₃₄₅₆₇₈₉'

/** Prices keep four significant digits; long runs of zeros collapse, as in 0.0₅1234. */
export function price(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return '—'
  if (x === 0) return '0'
  const a = Math.abs(x)
  if (a >= 1e9) return `${(x / 1e9).toFixed(2)}B`
  if (a >= 1000) return x.toLocaleString('en-US', { maximumFractionDigits: a >= 1e5 ? 0 : 2, minimumFractionDigits: a >= 1e5 ? 0 : 2 })
  if (a >= 1) return x.toFixed(a >= 100 ? 2 : 4)
  const zeros = Math.floor(-Math.log10(a))
  if (zeros < 4) return x.toFixed(zeros + 4)
  const digits = Math.round(a * 10 ** (zeros + 4)).toString().replace(/0+$/, '')
  return `${x < 0 ? '-' : ''}0.0${String(zeros).split('').map((c) => SUB[+c]).join('')}${digits || '0'}`
}

export function usd(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return '—'
  const a = Math.abs(x)
  if (a >= 1e9) return `$${(x / 1e9).toFixed(2)}B`
  if (a >= 1e6) return `$${(x / 1e6).toFixed(2)}M`
  if (a >= 1e4) return `$${(x / 1e3).toFixed(1)}K`
  if (a >= 1) return `$${x.toLocaleString('en-US', { minimumFractionDigits: a >= 1000 ? 0 : 2, maximumFractionDigits: a >= 1000 ? 0 : 2 })}`
  return a === 0 ? '$0' : a < 0.01 ? `$${price(x)}` : `$${x.toFixed(2)}`
}

export function amount(x: bigint | number, decimals = 18, digits = 5): string {
  const n = typeof x === 'number' ? x : Number(formatUnits(x, decimals))
  if (n === 0) return '0'
  const a = Math.abs(n)
  if (a < 10 ** -digits) return price(n)
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  return n.toLocaleString('en-US', { maximumFractionDigits: a >= 1000 ? 2 : digits })
}

export const pct = (x: number | null | undefined) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(Math.abs(x) >= 100 ? 0 : 2)}%`)
export const count = (n: number | bigint) => Number(n).toLocaleString('en-US')

export function ago(seconds: number | bigint): string {
  const s = Math.max(0, Date.now() / 1000 - Number(seconds))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

/** A short age for dense lists. */
export function since(seconds: number, now = Date.now() / 1000): string {
  const s = Math.max(0, Math.round(now - seconds))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}

/** Parse what someone typed. Null means "not a number yet"; extra decimals are cut, never rounded up. */
export function parse(text: string, decimals: number): bigint | null {
  const t = text.trim().replace(',', '.')
  if (!/^\d*\.?\d*$/.test(t) || !/\d/.test(t)) return null
  const [whole, frac = ''] = t.split('.')
  try {
    return parseUnits(`${whole || '0'}.${frac.slice(0, decimals) || '0'}`, decimals)
  } catch {
    return null
  }
}
export const plain = (x: bigint, decimals: number) => formatUnits(x, decimals)
