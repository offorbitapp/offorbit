import { motion } from 'motion/react'
import { useId, useMemo, useRef, useState } from 'react'
import type { Ladder } from '../chain/ladder.ts'
import { priceAtTick } from '../chain/math.ts'
import { baseOf, quoteOf, type DepthBar, type Pool } from '../chain/pools.ts'
import { amount, price } from './format.ts'

type Props = {
  pool: Pool
  ladder: Ladder
  lower: number
  upper: number
  depth?: DepthBar[]
  span: number
  onRange: (lower: number, upper: number) => void
}

const W = 640
const H = 196
const D = 58

/**
 * Two plots over one price axis: what your ladder places in each step, and what already rests in
 * the pool. They are kept apart because their sizes have nothing to do with each other.
 */
export function LadderChart({ pool, ladder, lower, upper, depth, span, onRange }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const id = useId().replace(/[^a-z0-9]/gi, '')
  const [hover, setHover] = useState<number | null>(null)
  const drag = useRef<'lower' | 'upper' | null>(null)
  const flip = pool.flipped
  const from = pool.tick - span
  const x = (tick: number) => {
    const t = ((tick - from) / (2 * span)) * W
    return flip ? W - t : t
  }
  const shown = (tick: number) => {
    const p = priceAtTick(tick, pool.token0.decimals, pool.token1.decimals)
    return flip ? 1 / p : p
  }
  const mid = Number(pool.sqrtPriceX96) / 2 ** 96
  const raw = mid * mid * 10 ** (pool.token0.decimals - pool.token1.decimals)

  const bars = useMemo(() => {
    const value = ladder.steps.map((s) => {
      const v0 = Number(s.amount0) / 10 ** pool.token0.decimals
      const v1 = Number(s.amount1) / 10 ** pool.token1.decimals
      return flip ? v0 + v1 / raw : v0 * raw + v1
    })
    const top = Math.max(...value, 0)
    // With no amounts typed yet, draw the shape itself.
    const peak = Math.max(...ladder.steps.map((s) => s.weight), 1)
    return ladder.steps.map((s, i) => ({ ...s, value: value[i], h: top > 0 ? value[i] / top : s.weight / peak }))
  }, [ladder, pool, flip, raw])
  const funded = ladder.total0 > 0n || ladder.total1 > 0n
  const deep = Math.max(...(depth ?? []).map((d) => d.value), 0)

  const tickFrom = (clientX: number) => {
    const r = svg.current!.getBoundingClientRect()
    const u = (clientX - r.left) / r.width
    return Math.round(from + (flip ? 1 - u : u) * 2 * span)
  }
  const s = pool.key.tickSpacing
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return
    const t = Math.round(tickFrom(e.clientX) / s) * s
    if (drag.current === 'lower' && t < upper) onRange(t, upper)
    if (drag.current === 'upper' && t > lower) onRange(lower, t)
  }
  const nudge = (which: 'lower' | 'upper') => (e: React.KeyboardEvent) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    const by = dir * (flip ? -1 : 1) * s * (e.shiftKey ? 10 : 1)
    if (which === 'lower' && lower + by < upper) onRange(lower + by, upper)
    if (which === 'upper' && upper + by > lower) onRange(lower, upper + by)
  }
  const base = baseOf(pool)
  const quote = quoteOf(pool)
  const h = hover == null ? null : bars[hover]

  return (
    <figure className="ladder-fig">
      <div className="legend">
        <span><i className="sw sw-below" />Below price, holds {quote.symbol}</span>
        <span><i className="sw sw-above" />Above price, holds {base.symbol}</span>
        <span><i className="sw sw-now" />Now {price(flip ? 1 / raw : raw)}</span>
        <span title="Heights use a square root so thin areas stay visible"><i className="sw sw-pool" />Already in the pool</span>
      </div>
      <svg ref={svg} viewBox={`0 0 ${W} ${H + D + 26}`} className="ladder-svg" onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerLeave={() => setHover(null)} role="group" aria-label={`Ladder from ${price(Math.min(shown(lower), shown(upper)))} to ${price(Math.max(shown(lower), shown(upper)))} ${quote.symbol}`}>
        <defs>
          <linearGradient id={`${id}w`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={H} y2="0"><stop offset="0" stopColor="#FFE3DA" /><stop offset=".16" stopColor="#F6907A" /><stop offset=".48" stopColor="#D8452F" /><stop offset="1" stopColor="#8E1518" /></linearGradient>
          <linearGradient id={`${id}c`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={H} y2="0"><stop offset="0" stopColor="#F9ECFF" /><stop offset=".16" stopColor="#D79CF0" /><stop offset=".48" stopColor="#A54BD6" /><stop offset="1" stopColor="#5C2087" /></linearGradient>
          <linearGradient id={`${id}n`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={H} y2="0"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#E9CAEF" /></linearGradient>
          <linearGradient id={`${id}r`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#E9CAEF" stopOpacity=".03" /><stop offset="1" stopColor="#E9CAEF" stopOpacity=".12" /></linearGradient>
          <linearGradient id={`${id}p`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#E9CAEF" stopOpacity="0" /><stop offset=".35" stopColor="#E9CAEF" /><stop offset="1" stopColor="#fff" /></linearGradient>
          <linearGradient id={`${id}h`}><stop offset="0" stopColor="#E9CAEF" stopOpacity="0" /><stop offset=".5" stopColor="#E9CAEF" stopOpacity=".34" /><stop offset="1" stopColor="#E9CAEF" stopOpacity="0" /></linearGradient>
          <mask id={`${id}m`} maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H + D + 4}>
            {bars.map((b, i) => {
              const w = Math.abs(x(b.upper) - x(b.lower))
              const pad = w > 6 ? 1 : w > 3 ? 0.5 : 0
              const n = Math.max(1, Math.round((w - 2 * pad) / 8))
              const each = Math.max(w - 2 * pad, 0.8) / n
              return Array.from({ length: n }, (_, j) => <rect key={`${i}.${j}`} x={Math.min(x(b.lower), x(b.upper)) + pad + j * each} y="0" width={n > 1 ? each - 1.1 : each} height={H} fill="#fff" />)
            })}
            <rect x="0" y={H} width={W} height={D + 4} fill="#fff" />
            <path d={Array.from({ length: Math.ceil(H / 6.5) }, (_, i) => `M0 ${H - i * 6.5}H${W}`).join('') + Array.from({ length: 9 }, (_, i) => `M0 ${H + D + 4 - i * 6.5}H${W}`).join('')} stroke="#000" strokeWidth="1.3" />
          </mask>
        </defs>
        <rect x="0" y="0" width={W} height={H} rx="10" fill="#14080a" />
        <rect x={Math.min(x(lower), x(upper))} y="0" width={Math.abs(x(upper) - x(lower))} height={H} fill={`url(#${id}r)`} />
        {(['glow', 'cells'] as const).map((layer) => (
          <g key={layer} className={`bars-${layer}`} mask={layer === 'cells' ? `url(#${id}m)` : undefined}>
            {bars.map((b, i) => {
              const above = flip ? b.side === 'below' : b.side === 'above'
              const height = Math.max(b.h * (H - 18), funded && b.liquidity === 0n ? 0 : 2)
              return <motion.rect key={i} x={Math.min(x(b.lower), x(b.upper))} width={Math.max(Math.abs(x(b.upper) - x(b.lower)), 0.8)} fill={`url(#${id}${b.side === 'at' ? 'n' : above ? 'c' : 'w'})`} opacity={hover == null || hover === i ? 1 : 0.5} initial={false} animate={{ y: H - height, height }} transition={{ type: 'spring', stiffness: 230, damping: 25 }} />
            })}
          </g>
        ))}
        {bars.map((b, i) => <rect key={i} x={Math.min(x(b.lower), x(b.upper))} y="0" width={Math.abs(x(b.upper) - x(b.lower))} height={H} fill="transparent" onPointerEnter={() => setHover(i)} />)}
        <g mask={`url(#${id}m)`}>
          {(depth ?? []).map((d, i) => {
            const a = Math.min(x(d.lower), x(d.upper))
            const v = deep > 0 ? Math.sqrt(d.value / deep) * (D - 8) : 0
            return <rect key={i} x={a + 0.5} y={H + D - v + 4} width={Math.max(Math.abs(x(d.upper) - x(d.lower)) - 1, 0.5)} height={v} fill="#8a5f72" />
          })}
        </g>
        <rect x={W / 2 - 26} y="0" width="52" height={H} fill={`url(#${id}h)`} pointerEvents="none" />
        <rect x={W / 2 - 0.8} y="0" width="1.6" height={H + D + 4} fill={`url(#${id}p)`} pointerEvents="none" />
        <circle className="price-dot" cx={W / 2} cy={H} r="3.4" fill="#fff" pointerEvents="none" />
        {(['lower', 'upper'] as const).map((k) => {
          const t = k === 'lower' ? lower : upper
          const px = Math.min(W - 2, Math.max(2, x(t)))
          return (
            <g key={k} className="handle" tabIndex={0} role="slider" aria-label={(k === 'lower') !== flip ? 'Lowest price' : 'Highest price'} aria-valuenow={shown(t)} aria-valuetext={`${price(shown(t))} ${quote.symbol}`} onKeyDown={nudge(k)}
              onPointerDown={(e) => { drag.current = k; svg.current!.setPointerCapture(e.pointerId) }}>
              <rect x={px - 14} y="0" width="28" height={H} fill="transparent" />
              <line x1={px} x2={px} y1="0" y2={H} stroke="#F6ECF5" strokeWidth="1.5" />
              <rect x={px - 6} y={H / 2 - 17} width="12" height="34" rx="6" fill="#F6ECF5" className="grip" />
              <path d={`M${px - 1.5} ${H / 2 - 6}v12M${px + 1.5} ${H / 2 - 6}v12`} stroke="#100607" strokeWidth="1" />
            </g>
          )
        })}
        {[0, 0.25, 0.5, 0.75, 1].map((u) => (
          <text key={u} x={u * W} y={H + D + 22} textAnchor={u === 0 ? 'start' : u === 1 ? 'end' : 'middle'} className="svg-tick">{price(shown(from + (flip ? 1 - u : u) * 2 * span))}</text>
        ))}
      </svg>
      <figcaption aria-live="off">
        {h ? (
          <>Step {hover! + 1}: {price(Math.min(shown(h.lower), shown(h.upper)))} to {price(Math.max(shown(h.lower), shown(h.upper)))}{' '}
            {funded ? <b>{[[h.amount0, pool.token0], [h.amount1, pool.token1]].filter(([a]) => (a as bigint) > 0n).map(([a, t]) => `${amount(a as bigint, (t as typeof base).decimals)} ${(t as typeof base).symbol}`).join(' + ') || 'not funded'}</b> : <b>{h.weight.toFixed(1)}× weight</b>}</>
        ) : 'Drag the two handles, or focus one and use the arrow keys. Hover a step for its numbers.'}
      </figcaption>
    </figure>
  )
}
