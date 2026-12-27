import { useMemo } from 'react'
import { txUrl } from '../chain/addresses.ts'
import { baseOf, quoteOf, type Pool } from '../chain/pools.ts'
import { readSwap, type Trade } from '../chain/tape.ts'
import { Empty, Loading } from './bits.tsx'
import { quoteUsd } from './book.ts'
import { useEthUsd, useTape } from './data.ts'
import { amount, price, since, usd } from './format.ts'
import { Balance } from './viz.tsx'

/** Every swap as a stem on a time line: buys rise, sells drop, longer means larger. */
function Stems({ trades, from, to }: { trades: Trade[]; from: number; to: number }) {
  const top = Math.sqrt(Math.max(...trades.map((t) => t.quote), 1e-30))
  const x = (t: number) => 4 + ((t - from) / Math.max(1, to - from)) * 992
  return (
    <svg className="stems" viewBox="0 0 1000 80" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" x2="1000" y1="40" y2="40" />
      {trades.map((t) => { const h = 3 + (Math.sqrt(t.quote) / top) * 35; return <rect key={t.key} className={t.buy ? 'buy' : 'sell'} x={x(t.time) - 1.5} y={t.buy ? 40 - h : 40} width="3" height={h} /> })}
    </svg>
  )
}

export function TradeTape({ pool }: { pool: Pool }) {
  const { data, error, isPending } = useTape(pool.id)
  const eth = useEthUsd().data
  const trades = useMemo(() => (data?.swaps ?? []).flatMap((s) => readSwap(pool, s) ?? []), [data, pool.id])
  const money = (q: number) => { const u = quoteUsd(pool, q, eth); return u == null ? `${amount(q, 18, 4)} ${quoteOf(pool).symbol}` : usd(u) }
  if (isPending) return <Loading rows={5} />
  if (error && !data) return <Empty title="Swaps are not loading">{error.message}</Empty>
  if (!trades.length || !data) return <Empty title="No swaps lately">Nobody has traded in this pool within the {data ? since(data.time - (data.head - data.from) * 0.148, data.time) : 'time'} we searched.</Empty>
  const sum = (buy: boolean) => trades.reduce((a, t) => a + (t.buy === buy ? t.quote : 0), 0)
  const [bought, sold] = [sum(true), sum(false)]
  const oldest = trades[trades.length - 1].time
  return (
    <div className="tapes">
      <div className="flow">
        <p><span className="buy">{money(bought)} bought</span><span className="fine">Last {trades.length} swaps, over {since(oldest, data.time)}</span><span className="sell">{money(sold)} sold</span></p>
        <Balance a={bought} b={sold} label={`${money(bought)} bought against ${money(sold)} sold`} />
        <Stems trades={trades} from={oldest} to={data.time} />
      </div>
      <table className="tape-table num">
        <thead><tr><th scope="col">Side</th><th scope="col" className="r">Price</th><th scope="col" className="r">{baseOf(pool).symbol}</th><th scope="col" className="r">Value</th><th scope="col" className="r">Age</th><th scope="col" className="r tape-tx">Transaction</th></tr></thead>
        <tbody>{trades.map((t) => (
          <tr key={t.key} className={data.time - t.time < 12 ? 'fresh' : ''}>
            <td className={t.buy ? 'buy' : 'sell'}>{t.buy ? 'Buy' : 'Sell'}</td><td className="r">{price(t.paid)}</td><td className="r">{amount(t.base, 18, 4)}</td><td className="r">{money(t.quote)}</td><td className="r dim">{since(t.time, data.time)}</td>
            <td className="r tape-tx"><a className="addr" href={txUrl(t.tx)} target="_blank" rel="noreferrer">{t.tx.slice(0, 8)}…</a></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}
