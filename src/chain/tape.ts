import { priceFromSqrt } from './math.ts'
import { baseOf, quoteOf, type Pool } from './pools.ts'

/** One Swap event. Amounts are what the pool gained or lost of each token, as decimal strings. */
export type Swap = { block: number; time: number; tx: string; log: number; d0: string; d1: string; sqrt: string }
export type Trade = { key: string; tx: string; time: number; buy: boolean; base: number; quote: number; paid: number; after: number }

/** Read a swap from the coin's side: the pool losing the coin means somebody bought it. */
export function readSwap(pool: Pool, s: Swap): Trade | null {
  const [db, dq] = pool.flipped ? [BigInt(s.d1), BigInt(s.d0)] : [BigInt(s.d0), BigInt(s.d1)]
  if (db === 0n || dq === 0n) return null
  const base = Math.abs(Number(db)) / 10 ** baseOf(pool).decimals
  const quote = Math.abs(Number(dq)) / 10 ** quoteOf(pool).decimals
  const raw = priceFromSqrt(BigInt(s.sqrt), pool.token0.decimals, pool.token1.decimals)
  return { key: `${s.tx}-${s.log}`, tx: s.tx, time: s.time, buy: db < 0n, base, quote, paid: quote / base, after: pool.flipped ? 1 / raw : raw }
}
