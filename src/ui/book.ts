import { baseOf, poolPrice, quoteOf, type Pool } from '../chain/pools.ts'
import type { Position } from '../chain/positions.ts'
import { useEthUsd, usePositions } from './data.ts'

/** Two raw amounts of a pool's tokens as one figure in its quote token. */
export const inQuote = (pool: Pool, a0: bigint, a1: bigint) => {
  const p = poolPrice(pool)
  const v0 = Number(a0) / 10 ** pool.token0.decimals
  const v1 = Number(a1) / 10 ** pool.token1.decimals
  return pool.flipped ? v0 + v1 * p : v0 * p + v1
}
/** Quote-token figures in dollars, for pools priced in USDG or ETH. Null when there is no honest rate. */
export const quoteUsd = (pool: Pool, v: number, eth: number | undefined) =>
  quoteOf(pool).symbol === 'USDG' ? v : quoteOf(pool).symbol === 'ETH' && eth ? v * eth : null

export const inRange = (p: Position) => p.liquidity > 0n && p.pool.tick >= p.lower && p.pool.tick < p.upper

/** The connected wallet's positions with their totals. */
export function useBook() {
  const q = usePositions()
  const eth = useEthUsd().data
  // A closed position leaves an empty NFT behind on v3. It holds nothing and earns nothing.
  const open = q.data?.filter((p) => p.liquidity > 0n || p.fees0 > 0n || p.fees1 > 0n) ?? []
  const worth = (p: Position) => quoteUsd(p.pool, inQuote(p.pool, p.amount0, p.amount1), eth) ?? 0
  const owed = (p: Position) => quoteUsd(p.pool, inQuote(p.pool, p.fees0, p.fees1), eth) ?? 0
  const groups = new Map<string, Position[]>()
  const tokens = new Map<string, { symbol: string; value: number }>()
  for (const p of open) {
    groups.set(p.pool.id, [...(groups.get(p.pool.id) ?? []), p])
    for (const [t, a0, a1] of [[p.pool.token0, p.amount0, 0n], [p.pool.token1, 0n, p.amount1]] as const) {
      const v = quoteUsd(p.pool, inQuote(p.pool, a0, a1), eth) ?? 0
      const key = t.symbol === 'ETH' ? 'ETH' : t.address
      tokens.set(key, { symbol: t.symbol, value: (tokens.get(key)?.value ?? 0) + v })
    }
  }
  const sum = (f: (p: Position) => number, of = open) => of.reduce((a, p) => a + f(p), 0)
  const live = open.filter(inRange)
  return {
    ...q, open, spent: (q.data?.length ?? 0) - open.length, eth, groups, total: sum(worth), fees: sum(owed), live: live.length, liveValue: sum(worth, live),
    pools: [...groups.values()].map((list) => ({ pool: list[0].pool, name: `${baseOf(list[0].pool).symbol} / ${quoteOf(list[0].pool).symbol}`, value: sum(worth, list), count: list.length })),
    tokens: [...tokens.entries()].map(([key, t]) => ({ key, ...t })),
  }
}
