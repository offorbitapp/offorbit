import type { Market, Side, Window } from './data.ts'

export const QUIET = 10
/** A pool with a huge volume and a handful of wallets is usually trading with itself. */
export const busy = (m: Market) => m.traders24h == null || m.traders24h >= QUIET

/** What traders paid in the last day, and that as a share of the pool's liquidity. */
export const fees24h = (m: Market) => (m.fee == null ? null : (m.volume24h * m.fee) / 100)
export const feeYield = (m: Market) => { const f = fees24h(m); return f == null || m.liquidity <= 0 ? null : (f / m.liquidity) * 100 }

export type Coin = { side: Side; lead: Market; liquidity: number; pools: number; volume: Record<Window, number>; change: Record<Window, number | null> }
const WINDOWS: Window[] = ['h1', 'h6', 'h24']

/** One row per coin. Pools add up, and price moves come from the coin's deepest pool. */
export function byCoin(markets: Market[]): Coin[] {
  const coins = new Map<string, Coin>()
  for (const m of [...markets].sort((a, b) => b.liquidity - a.liquidity)) {
    const key = m.base.symbol === 'ETH' ? 'ETH' : m.base.address
    const c = coins.get(key) ?? { side: m.base, lead: m, liquidity: 0, pools: 0, volume: { h1: 0, h6: 0, h24: 0 }, change: { h1: null, h6: null, h24: null } }
    c.liquidity += m.liquidity
    c.pools++
    for (const w of WINDOWS) { c.volume[w] += m[w].volume; c.change[w] ??= m[w].change }
    coins.set(key, c)
  }
  return [...coins.values()]
}
