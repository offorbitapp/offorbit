import { useEffect, useMemo, useRef, useState } from 'react'
import { priceAtTick } from '../chain/math.ts'
import { poolPrice, quoteOf, type Pool } from '../chain/pools.ts'
import { Choice, Loading } from './bits.tsx'
import { quoteUsd } from './book.ts'
import { useDepth, useEthUsd } from './data.ts'
import { amount, price, usd } from './format.ts'

const SPANS = [{ id: 100, label: '1%' }, { id: 296, label: '3%' }, { id: 953, label: '10%' }, { id: 4055, label: '50%' }]
const ROW = 15

/** What the pool will sell above the price and buy below it, slice by slice, worked out from its own ticks. */
export function Book({ pool }: { pool: Pool }) {
  const [span, setSpan] = useState(296)
  const eth = useEthUsd().data
  // As many rows as fit whole on each side, so none is cut in half.
  const box = useRef<HTMLDivElement>(null)
  const [side, setSide] = useState(9)
  useEffect(() => {
    const el = box.current!
    const o = new ResizeObserver(() => setSide(Math.max(4, Math.min(14, Math.floor((el.clientHeight - 56) / 2 / ROW)))))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const depth = useDepth(pool, span, side * 2, 15_000).data
  const sides = useMemo(() => {
    if (!depth || depth.length < 2) return null
    const half = depth.length / 2
    const at = (t: number) => { const p = priceAtTick(t, pool.token0.decimals, pool.token1.decimals); return pool.flipped ? 1 / p : p }
    const rows = depth.map((d) => ({ low: Math.min(at(d.lower), at(d.upper)), high: Math.max(at(d.lower), at(d.upper)), value: d.value })).sort((a, b) => a.low - b.low)
    const run = (list: typeof rows) => { let sum = 0; return list.map((r) => ({ ...r, sum: (sum += r.value) })) }
    const below = run(rows.slice(0, half).reverse())
    const above = run(rows.slice(half))
    return { below, above: [...above].reverse(), top: Math.max(...rows.map((r) => r.value), 1e-30), deep: Math.max(below.at(-1)?.sum ?? 0, above.at(-1)?.sum ?? 0, 1e-30) }
  }, [depth, pool.id, pool.flipped, pool.token0.decimals, pool.token1.decimals])
  const show = (v: number) => { const u = quoteUsd(pool, v, eth); return u == null ? amount(v, 18, 2) : usd(u) }
  const line = (r: { low: number; high: number; value: number; sum: number }, up: boolean) => (
    <li key={r.low} title={`${price(r.low)} to ${price(r.high)}`}>
      <i className="book-sum" style={{ width: `${(r.sum / sides!.deep) * 100}%` }} /><i className="book-size" style={{ width: `${(r.value / sides!.top) * 62}%` }} />
      <span>{price(up ? r.high : r.low)}</span><span>{show(r.value)}</span><span>{show(r.sum)}</span>
    </li>
  )
  return (
    <section className="tp book">
      <header className="tp-head"><h2>Depth</h2><Choice label="How far from the price" value={span} options={SPANS} onChange={setSpan} /></header>
      <div className="book-in" ref={box}>{!sides ? <Loading rows={6} /> : (
        <>
          <p className="book-cols"><span>{quoteOf(pool).symbol}</span><span>In slice</span><span>Running total</span></p>
          <ol className="book-above num">{sides.above.map((r) => line(r, true))}</ol>
          <p className="book-now num">{price(poolPrice(pool))}<small>pool price</small></p>
          <ol className="book-below num">{sides.below.map((r) => line(r, false))}</ol>
        </>
      )}</div>
    </section>
  )
}
