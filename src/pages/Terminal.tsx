import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import type { Hex } from 'viem'
import { ADDR } from '../chain/addresses.ts'
import { baseOf, feePct, isPoolId, poolPrice, quoteOf, type Pool } from '../chain/pools.ts'
import { Change, Empty, Equity, Loading, TokenIcon, WalletBtn } from '../ui/bits.tsx'
import { Book } from '../ui/Book.tsx'
import { inRange, quoteUsd, useBook } from '../ui/book.ts'
import { Candles } from '../ui/Candles.tsx'
import { get, useEthUsd, useMarkets, usePool, usePulse, type Market } from '../ui/data.ts'
import { count, price, usd } from '../ui/format.ts'
import { LadderPanel } from '../ui/LadderPanel.tsx'
import { MarketList, useShelf } from '../ui/MarketList.tsx'
import { star, useStars } from '../ui/stars.ts'
import { SwapPanel } from '../ui/SwapPanel.tsx'
import { feeYield } from '../ui/tokens.ts'
import { TradeTape } from '../ui/TradeTape.tsx'
import { Group } from './Positions.tsx'

const LAST = 'offorbit.last'
type Tab = 'swaps' | 'ladder' | 'yours'
const TABS: [Tab, string][] = [['swaps', 'Swaps'], ['ladder', 'Ladder'], ['yours', 'Your positions']]
const recall = () => { try { const x = localStorage.getItem(LAST); return x && isPoolId(x) ? x : null } catch { return null } }

export default function Terminal({ id: asked }: { id?: string }) {
  const id = (asked && isPoolId(asked) ? asked : recall() ?? ADDR.ethUsdPool).toLowerCase() as Hex
  const [, go] = useLocation()
  const [tab, setTab] = useState<Tab>('swaps')
  const [open, setOpen] = useState(false)
  const shelf = useShelf()
  const search = useRef<HTMLInputElement>(null)
  const pick = (m: { id: string }) => { setOpen(false); go(`/terminal/${m.id}`) }
  useEffect(() => { try { localStorage.setItem(LAST, id) } catch { /* private mode */ } }, [id])

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof Element && e.target.closest('input, select, textarea, dialog, [role="slider"]'))) return
    const step = e.key === 'j' ? 1 : e.key === 'k' ? -1 : 0
    if (e.key === '/') { e.preventDefault(); setOpen(true); search.current?.focus(); search.current?.select() }
    else if (step && shelf.rows.length) {
      const at = shelf.rows.findIndex((m) => m.id === id)
      pick(shelf.rows[(at + step + shelf.rows.length) % shelf.rows.length])
    } else if (/^[123]$/.test(e.key)) setTab(TABS[+e.key - 1][0])
  }
  useEffect(() => {
    const f = (e: KeyboardEvent) => keys.current(e)
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [])

  return (
    <div className={`term${open ? ' term-open' : ''}`} data-tab={tab}>
      <h1 className="unseen">Terminal</h1>
      <MarketList state={shelf} id={id} onPick={pick} search={search} />
      <Work key={id} id={id} tab={tab} setTab={setTab} onList={() => setOpen(!open)} />
      <Status />
    </div>
  )
}

function Work({ id, tab, setTab, onList }: { id: Hex; tab: Tab; setTab: (t: Tab) => void; onList: () => void }) {
  const { data: pool, error, isPending } = usePool(id)
  const listed = useMarkets().data?.markets.find((m) => m.id === id)
  const single = useQuery({ queryKey: ['markets', 'one', id], enabled: !listed, queryFn: () => get<{ market: Market | null }>(`/api/market?id=${id}`), retry: false, staleTime: 30_000 })
  const m = listed ?? single.data?.market
  useEffect(() => {
    if (pool) document.title = `${baseOf(pool).symbol} ${price(poolPrice(pool))} · OFFORBIT Terminal`
    return () => { document.title = 'OFFORBIT: liquidity ladders and crews on Robinhood Chain' }
  }, [pool])
  if (isPending) return <div className="tp term-wait"><Loading rows={10} /></div>
  if (error || !pool) return <div className="tp term-wait"><Empty title="This pool can’t be used here"><p>{error?.message}</p><Link href="/markets">Pick another market</Link></Empty></div>
  return (
    <>
      <Strip pool={pool} m={m} onList={onList} />
      <section className="tp term-chart"><Candles pool={pool} bare /></section>
      <section className="tp term-work">
        <div className="tabs2" role="tablist">{TABS.map(([k, name]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{name}</button>)}</div>
        <div className="term-body">{tab === 'swaps' ? <TradeTape pool={pool} /> : tab === 'ladder' ? <LadderPanel pool={pool} /> : <Yours pool={pool} />}</div>
      </section>
      <div className="term-side">
        <Book pool={pool} />
        <section className="tp term-swap"><header className="tp-head"><h2>Swap</h2></header><SwapPanel pool={pool} /></section>
      </div>
    </>
  )
}

function Strip({ pool, m, onList }: { pool: Pool; m: Market | null | undefined; onList: () => void }) {
  const base = baseOf(pool), quote = quoteOf(pool)
  const eth = useEthUsd().data
  const p = poolPrice(pool)
  const inUsd = quoteUsd(pool, p, eth)
  const fee = feePct(pool)
  const starred = useStars().has(pool.id)
  const was = useRef(p)
  const [move, setMove] = useState('')
  useEffect(() => {
    if (p === was.current) return
    setMove(p > was.current ? 'rose' : 'fell')
    was.current = p
    const t = setTimeout(() => setMove(''), 900)
    return () => clearTimeout(t)
  }, [p])
  const y = m && feeYield(m)
  return (
    <section className="tp strip">
      <div className="strip-pair">
        <button type="button" className={`star${starred ? ' star-on' : ''}`} aria-pressed={starred} aria-label={`Star ${base.symbol}`} onClick={() => star(pool.id)}>★</button>
        <TokenIcon symbol={base.symbol} logo={m?.base.logo} size={34} />
        <div><p><b>{base.symbol}</b> / {quote.symbol}{base.equity && <Equity />}</p><small><Link href={`/markets/${pool.id}`}>Uniswap v{pool.venue}, {fee == null ? 'changing fee' : `${fee}% fee`}</Link></small></div>
        <button type="button" className="btn btn-line btn-small strip-list" onClick={onList}>Markets</button>
      </div>
      <output className={`strip-price num ${move}`}>{price(p)}{inUsd != null && quote.symbol !== 'USDG' && <small>${price(inUsd)}</small>}</output>
      <dl>
        <div><dt>1h</dt><dd><Change x={m?.h1?.change} /></dd></div>
        <div><dt>6h</dt><dd><Change x={m?.h6?.change} /></dd></div>
        <div><dt>24h</dt><dd><Change x={m?.change24h} /></dd></div>
        <div><dt>Volume 24h</dt><dd>{usd(m?.volume24h)}</dd></div>
        <div><dt>Liquidity</dt><dd>{usd(m?.liquidity)}</dd></div>
        <div title="Fees traders paid in 24 hours as a share of the pool’s liquidity"><dt>Fees / liquidity</dt><dd>{y == null ? '—' : `${y.toFixed(y < 0.1 ? 3 : 2)}%`}</dd></div>
        <div><dt>Traders</dt><dd className={m?.traders24h != null && m.traders24h < 10 ? 'warn' : ''}>{m?.traders24h == null ? '—' : count(m.traders24h)}</dd></div>
      </dl>
    </section>
  )
}

function Yours({ pool }: { pool: Pool }) {
  const book = useBook()
  if (!book.data && !book.isPending) return <Empty title="Could not read your positions">{book.error?.message}</Empty>
  const list = book.groups.get(pool.id)
  if (!book.data) return <Empty title="Connect to see your positions"><WalletBtn kind="main" /></Empty>
  if (!list) return <Empty title="Nothing of yours in this pool">Open a ladder and it shows up here as soon as the block lands.</Empty>
  return <><p className="fine">{list.filter(inRange).length} of {list.length} earning right now.</p><Group list={list} toUsd={(p, v) => quoteUsd(p, v, book.eth)} fetching={book.isFetching} /></>
}

function Status() {
  const { data, isError } = usePulse()
  return (
    <footer className="tp status">
      <span className={isError ? 'warn' : ''}>{isError ? 'Chain unreachable' : data ? `Block ${count(data.block)}` : 'Connecting'}</span>
      {data && <><span>{Math.round(data.pace * 1000)} ms per block</span><span>Gas {data.gas.toFixed(3)} gwei</span></>}
      <span className="status-src">Price, depth and swaps: the pool. Volume and candles: GeckoTerminal.</span>
      <span className="status-keys"><kbd>/</kbd> search <kbd>J</kbd> <kbd>K</kbd> next and previous market <kbd>1</kbd>–<kbd>3</kbd> tabs</span>
    </footer>
  )
}
