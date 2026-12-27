import { useMemo } from 'react'
import { ADDR } from '../chain/addresses.ts'
import { priceAtTick } from '../chain/math.ts'
import { useDepth, usePool } from './data.ts'

export type Slice = { low: number; high: number; value: number }
export type Sky = { beams: { heights: number[]; at: number }; bars: Slice[]; now: number }

/** The ETH/USDG pool read from the chain: the dollars resting in each slice of price, `span` ticks either side of now. */
export function useSky(span = 600, slices = 72): Sky | null {
  const pool = usePool(ADDR.ethUsdPool).data
  const depth = useDepth(pool, span, slices).data
  return useMemo(() => {
    if (!pool || !depth?.length) return null
    const at = (tick: number) => { const p = priceAtTick(tick, pool.token0.decimals, pool.token1.decimals); return pool.flipped ? 1 / p : p }
    const bars = depth.map((d) => ({ low: Math.min(at(d.lower), at(d.upper)), high: Math.max(at(d.lower), at(d.upper)), value: d.value })).sort((a, b) => a.low - b.low)
    const top = Math.max(...bars.map((b) => b.value))
    if (!(top > 0)) return null
    const now = at(pool.tick)
    const k = bars.findIndex((b) => now < b.high)
    const i = k < 0 ? bars.length - 1 : k
    // Square root, so thin prices stay visible next to thick ones.
    return { beams: { heights: bars.map((b) => Math.sqrt(b.value / top)), at: i + Math.min(0.99, Math.max(0, (now - bars[i].low) / (bars[i].high - bars[i].low))) }, bars, now }
  }, [pool, depth])
}
