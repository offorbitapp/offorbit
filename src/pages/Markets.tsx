import { useQuery } from '@tanstack/react-query'
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'wouter'
import { isPoolId } from '../chain/pools.ts'
import { Btn, Change, Choice, Empty, Equity, Loading, TokenIcon } from '../ui/bits.tsx'
import { get, useMarkets, withSpans, type Market, type Window } from '../ui/data.ts'
import { ago, count, price, since, usd } from '../ui/format.ts'
import { star, useStars } from '../ui/stars.ts'
import { QUIET, busy, byCoin, fees24h, feeYield } from '../ui/tokens.ts'
import { Balance, HeatMap, Stat, Trail } from '../ui/viz.tsx'

type Tab = 'all' | 'stars' | 'stocks' | 'new'
type Col = 'price' | 'change' | 'volume' | 'flow' | 'traders' | 'liquidity' | 'yield' | 'age'
const WINDOWS: { id: Window; label: string }[] = [{ id: 'h1', label: '1h' }, { id: 'h6', label: '6h' }, { id: 'h24', label: '24h' }]
const FLOORS = [0, 25_000, 100_000, 1_000_000]
const born = (m: Market) => (m.createdAt ? Date.parse(m.createdAt) / 1000 : null)
const flow = (s: Market['h1']) => (s.buys + s.sells > 0 ? s.buys / (s.buys + s.sells) : null)
const HEADS: { id: Col; label: string; title?: string; of: (m: Market, w: Window) => number | null }[] = [
  { id: 'price', label: 'Price', of: (m) => m.priceUsd },
  { id: 'change', label: 'Change', of: (m, w) => m[w].change },
  { id: 'volume', label: 'Volume', of: (m, w) => m[w].volume },
  { id: 'flow', label: 'Buys / sells', title: 'Number of buys against number of sells', of: (m, w) => flow(m[w]) },
  { id: 'traders', label: 'Traders', of: (m, w) => m[w].traders },
  { id: 'liquidity', label: 'Liquidity', of: (m) => m.liquidity },
  { id: 'yield', label: 'Fees / liquidity', title: 'Fees traders paid in 24 hours as a share of the pool’s liquidity. It says nothing about tomorrow.', of: feeYield },
  { id: 'age', label: 'Age', of: (m) => { const t = born(m); return t && Date.now() / 1000 - t } },
]

export default function Markets() {
  const { data, isPending, error, refetch } = useMarkets()
  const [tab, setTab] = useState<Tab>('all')
  const [w, setW] = useState<Window>('h24')
  const [view, setView] = useState<'table' | 'map'>('table')
  const [sort, setSort] = useState<{ col: Col; down: boolean }>({ col: 'volume', down: true })
  const [floor, setFloor] = useState(0)
  const [quote, setQuote] = useState('')
  const [venue, setVenue] = useState(0)
  const [quiet, setQuiet] = useState(false)
  const [text, setText] = useState('')
  const stars = useStars()
  const q = useDeferredValue(text.trim())
  const [, go] = useLocation()

  const found = useQuery({
    queryKey: ['markets', 'search', q], enabled: q.length >= 2 && !isPoolId(q), staleTime: 60_000,
    queryFn: () => get<{ markets: Market[] }>(`/api/market?q=${encodeURIComponent(q)}`).then((r) => r.markets.map(withSpans)),
  })

  const { rows, hushed } = useMemo(() => {
    const all = data?.markets ?? []
    let list = all
    if (tab === 'stocks') list = list.filter((m) => m.base.equity)
    if (tab === 'stars') list = list.filter((m) => stars.has(m.id))
    if (tab === 'new') list = list.filter((m) => m.createdAt && Date.now() - Date.parse(m.createdAt) < 7 * 86400_000)
    if (q) {
      const s = q.toLowerCase()
      const local = all.filter((m) => [m.base.symbol, m.base.name, m.quote.symbol, m.base.address, m.id].some((v) => v.toLowerCase().includes(s)))
      const ids = new Set(local.map((m) => m.id))
      list = [...local, ...(found.data ?? []).filter((m) => !ids.has(m.id))]
    }
    list = list.filter((m) => m.liquidity >= floor && (!quote || (quote === 'other' ? !['ETH', 'USDG'].includes(m.quote.symbol) : m.quote.symbol === quote)) && (!venue || m.venue === venue))
    const alive = list.filter(busy)
    const use = quiet || q || tab !== 'all' ? list : alive
    const of = HEADS.find((h) => h.id === sort.col)!.of
    const last = sort.down ? -Infinity : Infinity
    return { rows: [...use].sort((a, b) => ((of(b, w) ?? last) - (of(a, w) ?? last) || 0) * (sort.down ? 1 : -1)), hushed: list.length - alive.length }
  }, [data, tab, sort, quiet, q, found.data, floor, quote, venue, stars, w])

  const coins = useMemo(() => byCoin(rows), [rows])
  const sum = (f: (m: Market) => number) => rows.reduce((a, m) => a + f(m), 0)
  const up = coins.filter((c) => (c.change[w] ?? 0) > 0).length
  const down = coins.filter((c) => (c.change[w] ?? 0) < 0).length
  const cells: Record<Col, (m: Market) => ReactNode> = {
    price: (m) => (m.priceUsd == null ? '—' : `$${price(m.priceUsd)}`),
    change: (m) => <Change x={m[w].change} />,
    volume: (m) => usd(m[w].volume),
    flow: (m) => <Balance a={m[w].buys} b={m[w].sells} label={`${count(m[w].buys)} buys, ${count(m[w].sells)} sells`} />,
    traders: (m) => { const n = m[w].traders; return n == null ? '—' : w === 'h24' && n < QUIET ? <span className="warn" title="Few wallets behind this volume">{count(n)}</span> : count(n) },
    liquidity: (m) => usd(m.liquidity),
    yield: (m) => { const y = feeYield(m); return y == null ? '—' : `${y.toFixed(y < 0.1 ? 3 : 2)}%` },
    age: (m) => { const t = born(m); return t ? since(t) : '—' },
  }

  return (
    <div className="wrap wrap-wide">
      <div className="page-head">
        <h1>Markets</h1>
        <p>Uniswap v3 and v4 pools on Robinhood Chain that you can really open a position in.</p>
      </div>
      <dl className="stat-grid">
        <Stat name="Volume" value={data ? usd(sum((m) => m[w].volume)) : '—'} note={data && `${count(sum((m) => m[w].buys + m[w].sells))} swaps`} />
        <Stat name="Liquidity" value={data ? usd(sum((m) => m.liquidity)) : '—'} note={data && `${count(rows.length)} pools shown`} />
        <Stat name="Fees paid, 24 hours" value={data ? usd(sum((m) => fees24h(m) ?? 0)) : '—'} note="By traders, to liquidity" />
        <Stat name="Up or down" value={data ? `${up} / ${down}` : '—'}><Balance a={up} b={down} label={`${up} coins up, ${down} down`} /></Stat>
      </dl>
      <div className="bar">
        <Choice label="Which pools" value={tab} onChange={setTab} options={[{ id: 'all', label: 'All' }, { id: 'stars', label: 'Starred' }, { id: 'stocks', label: 'Stocks' }, { id: 'new', label: 'New this week' }]} />
        <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); if (isPoolId(q)) go(`/markets/${q}`) }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Token name, address or pool id" aria-label="Search markets" spellCheck={false} />
          {isPoolId(q) && <Btn small kind="main" type="submit">Open pool</Btn>}
        </form>
      </div>
      <div className="bar bar-fine">
        <div className="picks-row">
          <Choice label="Look back" value={w} options={WINDOWS} onChange={setW} />
          <Choice label="View" value={view} options={[{ id: 'table', label: 'Table' }, { id: 'map', label: 'Heat map' }]} onChange={setView} />
        </div>
        <div className="picks-row">
          <select aria-label="Least liquidity" value={floor} onChange={(e) => setFloor(+e.target.value)}>{FLOORS.map((f) => <option key={f} value={f}>{f ? `Over ${usd(f).replace('.0', '').replace('.00', '')} liquidity` : 'Any liquidity'}</option>)}</select>
          <select aria-label="Priced in" value={quote} onChange={(e) => setQuote(e.target.value)}><option value="">Any pair</option><option value="ETH">Priced in ETH</option><option value="USDG">Priced in USDG</option><option value="other">Other pairs</option></select>
          <select aria-label="Uniswap version" value={venue} onChange={(e) => setVenue(+e.target.value)}><option value={0}>v3 and v4</option><option value={3}>Uniswap v3</option><option value={4}>Uniswap v4</option></select>
        </div>
      </div>
      {isPending ? <Loading rows={10} /> : error ? (
        <Empty title="Market list unavailable">{error.message} You can still open any pool by pasting its id above.<p><Btn onClick={() => refetch()}>Try again</Btn></p></Empty>
      ) : !rows.length ? (
        <Empty title={q ? `Nothing matches “${q}”` : tab === 'stars' ? 'No starred markets yet' : 'Nothing here right now'}>{found.isFetching ? 'Still searching.' : tab === 'stars' && !q ? 'Press the star beside a market to keep it here. Stars stay in this browser.' : 'Try a different name or filter, or paste a pool id.'}</Empty>
      ) : view === 'map' ? <HeatMap coins={coins} by="volume" window={w} /> : (
        <div className="table-wrap">
          <table className="table markets">
            <thead><tr><th scope="col" className="c-star"><span className="unseen">Star</span></th><th scope="col">Token</th><th scope="col" className="c-trail">Last day</th>{HEADS.map((h) => (
              <th key={h.id} scope="col" title={h.title} className={`r c-${h.id}`} aria-sort={sort.col === h.id ? (sort.down ? 'descending' : 'ascending') : undefined}><button type="button" onClick={() => setSort((s) => ({ col: h.id, down: s.col === h.id ? !s.down : true }))}>{h.label}{sort.col === h.id && (sort.down ? ' ↓' : ' ↑')}</button></th>
            ))}<th scope="col" className="r c-go"><span className="unseen">Terminal</span></th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} onClick={() => go(`/markets/${m.id}`)}>
                  <td className="c-star"><button type="button" className={`star${stars.has(m.id) ? ' star-on' : ''}`} aria-pressed={stars.has(m.id)} aria-label={`Star ${m.base.symbol}`} onClick={(e) => { e.stopPropagation(); star(m.id) }}>★</button></td>
                  <td><a href={`/markets/${m.id}`} onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); e.stopPropagation(); go(`/markets/${m.id}`) } }} className="tok-cell">
                    <TokenIcon symbol={m.base.symbol} logo={m.base.logo} size={32} />
                    <span><b>{m.base.symbol}<i>/{m.quote.symbol}</i>{m.base.equity && <Equity />}</b><small>{m.base.name} · v{m.venue}{m.fee != null && ` · ${m.fee}%`}</small></span>
                  </a></td>
                  <td className="c-trail"><Trail points={m.trail} /></td>
                  {HEADS.map((h) => <td key={h.id} className={`r num c-${h.id}`}>{cells[h.id](m)}</td>)}
                  <td className="r c-go"><Link href={`/terminal/${m.id}`} className="go" onClick={(e: React.MouseEvent) => e.stopPropagation()} aria-label={`Open ${m.base.symbol} in the terminal`}>Trade</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (
        <div className="fine list-note">
          <p>
            {count(data.seen)} pools checked {ago(data.updatedAt / 1000)}. Left out: {count(data.thin)} with under {usd(data.floor)} of liquidity, and {count(data.unusable)} that run custom hooks or that Uniswap’s position manager does not know. “Last day” joins the prices GeckoTerminal reports for 24 hours, 6 hours, 1 hour, 30, 15 and 5 minutes ago.
            {!data.checked && ' The chain did not answer in time, so v4 pools are missing from this list.'}
            {data.partial && ' GeckoTerminal answered only part of the request, so some rows come from DexScreener, which does not count traders.'}
          </p>
          {tab === 'all' && !q && hushed > 0 && <Btn small onClick={() => setQuiet(!quiet)}>{quiet ? `Hide pools with under ${QUIET} traders` : `Show ${hushed} pools with under ${QUIET} traders`}</Btn>}
        </div>
      )}
    </div>
  )
}
