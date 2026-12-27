import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'wouter'
import { TokenIcon } from './bits.tsx'
import type { Window } from './data.ts'
import { pct, usd } from './format.ts'
import { treemap } from './treemap.ts'
import type { Coin } from './tokens.ts'

/** The day's price at the few moments the data source reports. Time runs on a square-root scale, so the last hour has room. */
export function Trail({ points, width = 84, height = 26 }: { points: [number, number][]; width?: number; height?: number }) {
  if (points.length < 3) return <span className="dim">—</span>
  const vs = points.map((p) => p[1])
  const [lo, hi] = [Math.min(...vs), Math.max(...vs)]
  const far = Math.sqrt(points[0][0])
  const xy = points.map(([ago, v]) => [2 + (1 - Math.sqrt(ago) / far) * (width - 5), hi === lo ? height / 2 : 3 + (1 - (v - lo) / (hi - lo)) * (height - 6)])
  const up = vs[vs.length - 1] >= vs[0]
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const end = xy[xy.length - 1]
  return (
    <svg className={`trail ${up ? 'trail-up' : 'trail-down'}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={up ? 'Higher than a day ago' : 'Lower than a day ago'}>
      <polygon points={`${xy[0][0]},${height} ${line} ${end[0]},${height}`} /><polyline points={line} /><circle cx={end[0]} cy={end[1]} r="2" />
    </svg>
  )
}

/** Two amounts against each other, with a gap at the meeting point. */
export function Balance({ a, b, label, plain }: { a: number; b: number; label: string; plain?: boolean }) {
  const share = a + b > 0 ? a / (a + b) : null
  return <span className={`balance${plain ? ' balance-plain' : ''}`} role="img" aria-label={label} title={label}>{share != null && <>{share > 0 && <i className="one" style={{ flexGrow: Math.max(share, 0.02) }} />}{share < 1 && <i className="two" style={{ flexGrow: Math.max(1 - share, 0.02) }} />}</>}</span>
}

/** Parts of a whole, biggest first: a name, a bar and a figure. */
export function Shares({ rows, empty }: { rows: { key: string; name: ReactNode; value: number; note: ReactNode; href?: string }[]; empty: ReactNode }) {
  const total = rows.reduce((a, r) => a + r.value, 0)
  if (!(total > 0)) return <p className="fine">{empty}</p>
  const top = Math.max(...rows.map((r) => r.value))
  return (
    <ul className="shares">{rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value).map((r) => (
      <li key={r.key}><span className="shares-name">{r.href ? <Link href={r.href}>{r.name}</Link> : r.name}</span><span className="dots"><i style={{ width: `${(r.value / top) * 100}%` }} /></span><span className="num">{((r.value / total) * 100).toFixed(1)}%<small>{r.note}</small></span></li>
    ))}</ul>
  )
}

/** One bar per value, newest on the right. */
export function Pulse({ values, label }: { values: number[]; label: string }) {
  const top = Math.max(...values, 1e-9)
  return (
    <svg className="pulse" viewBox={`0 0 ${values.length * 4} 64`} preserveAspectRatio="none" role="img" aria-label={label}>
      {values.map((v, i) => { const h = Math.max(1.5, (v / top) * 62); return <rect key={i} x={i * 4 + 0.5} y={64 - h} width="3" height={h} /> })}
    </svg>
  )
}

const FULL: Record<Window, number> = { h1: 3, h6: 6, h24: 12 }
const REST = [47, 25, 32], RISE = [138, 52, 190], FALL = [178, 42, 38]
const shade = (x: number | null, full: number) => {
  const t = Math.min(1, Math.abs(x ?? 0) / full)
  const to = (x ?? 0) >= 0 ? RISE : FALL
  return `rgb(${REST.map((c, i) => Math.round(c + (to[i] - c) * t)).join(' ')})`
}

/** Every listed coin at once: area is money, colour is the price move. */
export function HeatMap({ coins, by, window: w }: { coins: Coin[]; by: 'volume' | 'liquidity'; window: Window }) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState([0, 0])
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setSize([e.contentRect.width, e.contentRect.height]))
    o.observe(box.current!)
    return () => o.disconnect()
  }, [])
  // The square root keeps ETH from pushing every other coin off the board. The caption says so.
  const amountOf = (c: Coin) => (by === 'volume' ? c.volume[w] : c.liquidity)
  const tiles = useMemo(() => treemap(coins, (c) => Math.sqrt(amountOf(c)), size[0], size[1]), [coins, by, w, size])
  return (
    <figure className="heat">
      <div ref={box} className="heat-in">
        {tiles.map(({ item: c, x, y, w: tw, h: th }) => {
          const room = Math.min(tw / 4.4, th / 2.6)
          return (
            <Link key={c.lead.id} href={`/terminal/${c.lead.id}`} className="tile" title={`${c.side.name}: ${pct(c.change[w])}, ${usd(amountOf(c))} ${by}`}
              style={{ transform: `translate(${x}px, ${y}px)`, width: Math.max(tw - 2, 1), height: Math.max(th - 2, 1), background: shade(c.change[w], FULL[w]), fontSize: Math.min(26, Math.max(10, room * 0.8)) }}>
              {tw > 92 && th > 84 && <TokenIcon symbol={c.side.symbol} logo={c.side.logo} size={Math.min(36, th * 0.26)} />}
              {tw > 40 && th > 24 && <b>{c.side.symbol}</b>}
              {tw > 46 && th > 42 && <span className="num">{pct(c.change[w])}</span>}
            </Link>
          )
        })}
      </div>
      <figcaption className="fine"><span className="num">−{FULL[w]}%</span><i className="heat-key" /><span className="num">+{FULL[w]}%</span><span>Tile area follows the square root of {by}, so small coins stay visible.</span></figcaption>
    </figure>
  )
}

/** A running count drawn as steps, from the first day until now. */
export function Growth({ steps, from }: { steps: [number, number][]; from: number }) {
  const now = Date.now() / 1000
  const list = steps.filter(([t]) => t <= now).sort((a, b) => a[0] - b[0])
  const total = list.reduce((a, [, n]) => a + n, 0)
  const x = (t: number) => (Math.max(0, t - from) / Math.max(1, now - from)) * 200
  let sum = 0
  let d = 'M0 46'
  for (const [t, n] of list) { d += `H${x(t).toFixed(1)}`; sum += n; d += `V${(46 - (total > 0 ? sum / total : 0) * 42).toFixed(1)}` }
  d += 'H200'
  return <svg className="growth" viewBox="0 0 200 48" preserveAspectRatio="none" aria-hidden="true"><path className="growth-fill" d={`${d}V48H0Z`} /><path d={d} /></svg>
}

/** A figure with its name, and room for a note or a small drawing. */
export const Stat = ({ name, value, note, children }: { name: string; value: ReactNode; note?: ReactNode; children?: ReactNode }) => (
  <div className="stat"><dt>{name}</dt><dd className="num">{value}</dd>{note && <dd className="stat-note">{note}</dd>}{children && <dd className="stat-fig">{children}</dd>}</div>
)
