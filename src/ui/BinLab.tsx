import { useEffect, useRef, useState } from 'react'
import { Link } from 'wouter'
import { ADDR } from '../chain/addresses.ts'
import { mountBins, type BinStage } from '../gl/bins.ts'
import { Choice } from './bits.tsx'
import { price, usd } from './format.ts'
import { useSky } from './sky.ts'

const N = 40
const SPANS = [{ id: 198, label: '±2%' }, { id: 583, label: '±6%' }, { id: 1823, label: '±20%' }]

/** The ETH/USDG pool as forty slices of price. Every column, price and dollar here is read from the chain. */
export function BinLab() {
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<BinStage>(null)
  const [span, setSpan] = useState(583)
  const [over, setOver] = useState<number | null>(null)
  const sky = useSky(span, N)
  const goal = useRef(N / 2)
  const n = sky?.bars.length ?? N
  goal.current = sky?.beams.at ?? n / 2

  useEffect(() => {
    const canvas = document.createElement('canvas')
    box.current!.append(canvas)
    let at = goal.current
    // The light stands at the pool's price and glides when a new reading moves it.
    const s = mountBins(canvas, n, (_, dt) => (at += (goal.current - at) * Math.min(1, dt * 5)), () => {})
    stage.current = s
    return () => { stage.current = null; s.stop(); canvas.remove() }
  }, [n])
  useEffect(() => { if (sky) stage.current?.setHeights(sky.beams.heights.map((h) => h * 0.94)) }, [sky, n])

  const look = (k: number | null) => {
    if (k === over) return
    setOver(k)
    if (k != null) stage.current?.ripple(k + 0.5)
  }
  const point = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    look(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))))
  }
  const nudge = (e: React.KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!by) return
    e.preventDefault()
    look(Math.min(n - 1, Math.max(0, (over ?? Math.floor(goal.current)) + by)))
  }

  const sum = (f: (i: number) => boolean) => sky?.bars.reduce((a, b, i) => a + (f(i) ? b.value : 0), 0) ?? 0
  const here = sky ? Math.floor(sky.beams.at) : 0
  const share = sky ? sky.beams.at - here : 0
  const mid = sky?.bars[here]?.value ?? 0
  const below = sum((i) => i < here) + mid * share
  const above = sum((i) => i > here) + mid * (1 - share)
  const slice = sky && over != null ? sky.bars[over] : null

  return (
    <section className="lab">
      <div className="wrap lab-top">
        <div>
          <h2>One pool,<br />forty price steps</h2>
          <p>This is a live ETH/USDG pool on Robinhood Chain. Each column is a slice of price, and its height is the money resting there. A ladder puts your deposit into the slices you choose, in one signature. When price climbs through a slice it sells ETH for USDG. When price falls, it buys back.</p>
        </div>
        <div className="lab-side">
          <Choice label="How far from the price" value={span} options={SPANS} onChange={(v) => { setSpan(v); setOver(null) }} />
          <p>How far to look on each side of the current price.</p>
          <Link href={`/markets/${ADDR.ethUsdPool}`} className="btn btn-main">Build a ladder here</Link>
        </div>
      </div>
      <div ref={box} className={`lab-stage${sky ? '' : ' lab-wait'}`} role="slider" tabIndex={0} aria-label="Slice of price" aria-valuemin={1} aria-valuemax={n} aria-valuenow={(over ?? here) + 1}
        aria-valuetext={sky ? `${price(sky.bars[over ?? here].low)} to ${price(sky.bars[over ?? here].high)} USDG holds ${usd(sky.bars[over ?? here].value)}` : 'Reading the pool'}
        onKeyDown={nudge} onBlur={() => look(null)} onPointerDown={point} onPointerMove={point} onPointerLeave={() => look(null)} onPointerCancel={() => look(null)}>
        {sky && over != null && <i className="lab-pick" style={{ left: `${(over / n) * 100}%`, width: `${100 / n}%` }} />}
      </div>
      <div className="wrap lab-read">
        <div className="split-bar" aria-hidden="true"><i style={{ transform: `scaleX(${below + above > 0 ? below / (below + above) : 0.5})` }} /></div>
        <dl>
          <div><dt><i className="sw sw-below" />USDG waiting below</dt><dd className="num">{sky ? usd(below) : '—'}</dd></div>
          <div>{slice
            ? <><dt><span className="num">{price(slice.low)} to {price(slice.high)}</span></dt><dd className="num">{usd(slice.value)}</dd></>
            : <><dt>ETH in USDG now</dt><dd className="num">{sky ? price(sky.now) : '—'}</dd></>}</div>
          <div><dt><i className="sw sw-above" />ETH for sale above</dt><dd className="num">{sky ? usd(above) : '—'}</dd></div>
        </dl>
        <p className="fine">Read from the pool every minute. Heights use a square-root scale so thin slices stay visible. Point at a column to see what it holds.</p>
      </div>
    </section>
  )
}
