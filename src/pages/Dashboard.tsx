import { useMemo, useState } from 'react'
import { Link } from 'wouter'
import { Change, Choice, Empty, Emblem, Loading, TokenIcon, WalletBtn } from '../ui/bits.tsx'
import { useBook } from '../ui/book.ts'
import { useEthUsd, useMarkets, usePulse, useRanked, type Window } from '../ui/data.ts'
import { ago, amount, count, price, usd } from '../ui/format.ts'
import { busy, byCoin, fees24h, type Coin } from '../ui/tokens.ts'
import { Balance, HeatMap, Pulse, Shares, Stat, Trail } from '../ui/viz.tsx'
import { useWallet } from '../ui/wallet.tsx'

const WINDOWS: { id: Window; label: string }[] = [{ id: 'h1', label: '1h' }, { id: 'h6', label: '6h' }, { id: 'h24', label: '24h' }]
const NAMES: Record<Window, string> = { h1: 'hour', h6: '6 hours', h24: '24 hours' }

export default function Dashboard() {
  const { data, isPending, error } = useMarkets()
  const eth = useEthUsd().data
  const pulse = usePulse().data
  const [w, setW] = useState<Window>('h24')
  const [by, setBy] = useState<'volume' | 'liquidity'>('volume')
  const markets = useMemo(() => (data?.markets ?? []).filter(busy), [data])
  const coins = useMemo(() => byCoin(markets), [markets])
  const sum = (f: (m: (typeof markets)[number]) => number) => markets.reduce((a, m) => a + f(m), 0)
  const moved = coins.filter((c) => c.change[w] != null)
  const [up, down] = [moved.filter((c) => c.change[w]! > 0).length, moved.filter((c) => c.change[w]! < 0).length]
  const ranked = [...moved].sort((a, b) => b.change[w]! - a.change[w]!)
  const stocks = coins.filter((c) => c.side.equity).sort((a, b) => b.volume.h24 - a.volume.h24).slice(0, 10)
  const ethCoin = coins.find((c) => c.side.symbol === 'ETH')
  return (
    <div className="wrap wrap-wide">
      <div className="page-head page-head-row">
        <div><h1>Dashboard</h1><p>Robinhood Chain right now, and what your wallet has working in it.</p></div>
        <Choice label="Look back" value={w} options={WINDOWS} onChange={setW} />
      </div>
      <dl className="stat-grid">
        <Stat name="ETH in USDG" value={eth ? price(eth) : '—'} note={<><Change x={ethCoin?.change[w]} /> in {NAMES[w]}</>} />
        <Stat name={`Volume, ${NAMES[w]}`} value={data ? usd(sum((m) => m[w].volume)) : '—'} note={data ? `${count(sum((m) => m[w].buys + m[w].sells))} swaps` : undefined} />
        <Stat name="Liquidity" value={data ? usd(sum((m) => m.liquidity)) : '—'} note={data ? `${markets.length} pools, ${coins.length} coins` : undefined} />
        <Stat name="Fees paid, 24 hours" value={data ? usd(sum((m) => fees24h(m) ?? 0)) : '—'} note="By traders, in listed pools" />
        <Stat name={`Up or down, ${NAMES[w]}`} value={data ? `${up} / ${down}` : '—'}><Balance a={up} b={down} label={`${up} coins up, ${down} down`} /></Stat>
        <Stat name="Gas used, last 100 blocks" value={pulse ? <>{pulse.gas.toFixed(3)}<em>gwei</em></> : '—'}>{pulse && <Pulse values={pulse.fill} label="Load of each of the last 100 blocks" />}</Stat>
      </dl>
      {isPending ? <Loading rows={8} /> : error ? <Empty title="Market data unavailable">{error.message}</Empty> : (
        <>
          <section className="card">
            <header className="card-head"><h2>Every listed coin</h2><Choice label="Tile size" value={by} options={[{ id: 'volume', label: 'By volume' }, { id: 'liquidity', label: 'By liquidity' }]} onChange={setBy} /></header>
            <HeatMap coins={coins} by={by} window={w} />
          </section>
          <div className="thirds">
            <Movers title={`Up most, ${NAMES[w]}`} rows={ranked.filter((c) => c.change[w]! > 0).slice(0, 7)} w={w} empty="Nothing is up." />
            <Movers title={`Down most, ${NAMES[w]}`} rows={ranked.filter((c) => c.change[w]! < 0).slice(-7).reverse()} w={w} empty="Nothing is down." />
            <Movers title="Robinhood stock tokens" rows={stocks} w={w} empty="No stock token is listed right now." />
          </div>
          <div className="halves">
            <Wallet />
            <Board />
          </div>
          <p className="fine">Volume, liquidity and price moves from GeckoTerminal{data.partial ? ' and DexScreener' : ''}, {ago(data.updatedAt / 1000)}. ETH, gas and blocks from the chain. Pools with under 10 traders a day are left out.</p>
        </>
      )}
    </div>
  )
}

const Movers = ({ title, rows, w, empty }: { title: string; rows: Coin[]; w: Window; empty: string }) => (
  <section className="card movers"><header className="card-head"><h2>{title}</h2></header>
    {!rows.length ? <p className="fine">{empty}</p> : <ul>{rows.map((c) => (
      <li key={c.lead.id}><Link href={`/terminal/${c.lead.id}`}><TokenIcon symbol={c.side.symbol} logo={c.side.logo} size={28} /><span><b>{c.side.symbol}</b><small>{usd(c.volume[w])} traded</small></span><Trail points={c.lead.trail} width={66} /><span className="num r">{c.lead.priceUsd == null ? '—' : `$${price(c.lead.priceUsd)}`}<small><Change x={c.change[w]} /></small></span></Link></li>
    ))}</ul>}
  </section>
)

function Wallet() {
  const { address } = useWallet()
  const b = useBook()
  return (
    <section className="card"><header className="card-head"><h2>Your liquidity</h2>{address && <Link href="/positions" className="link">All positions</Link>}</header>
      {!address ? <Empty title="Connect to see your side"><p>Value, uncollected fees and where your money sits, read from your position NFTs.</p><WalletBtn kind="main" /></Empty>
        : b.isPending ? <Loading rows={4} /> : b.error ? <p className="bad">{b.error.message}</p> : !b.open.length ? <Empty title="Nothing working yet"><Link href="/terminal" className="btn btn-main">Open the terminal</Link></Empty> : (
          <>
            <dl className="stat-grid stat-grid-3 flat"><Stat name="In pools" value={usd(b.total)} /><Stat name="Fees to collect" value={usd(b.fees)} /><Stat name="Earning now" value={`${b.live} of ${b.open.length}`} /></dl>
            <Shares empty="Nothing priced in ETH or USDG." rows={b.pools.map((p) => ({ key: p.pool.id, name: p.name, value: p.value, note: usd(p.value), href: `/terminal/${p.pool.id}` }))} />
          </>
        )}
    </section>
  )
}

function Board() {
  const { list, loading, error } = useRanked()
  return (
    <section className="card"><header className="card-head"><h2>Crews</h2><Link href="/stats" className="link">OFFORBIT statistics</Link></header>
      {loading ? <Loading rows={5} /> : error ? <p className="bad">{error.message}</p> : (
        <ol className="top-crews">{list.slice(0, 5).map((c) => <li key={c.id.toString()}><Link href={`/crews/${c.id}`}><Emblem id={c.id} size={40} /><span><b>{c.name}</b><small>{c.members === 0n ? 'Open: needs a captain' : `${count(c.members)} ${c.members === 1n ? 'member' : 'members'}`}</small></span><span className="num">{c.power == null ? '—' : `${amount(c.power, 18, 3)} ETH`}</span></Link></li>)}</ol>
      )}
    </section>
  )
}
