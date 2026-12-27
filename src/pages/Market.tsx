import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link } from 'wouter'
import type { Hex } from 'viem'
import { isNative } from '../chain/addresses.ts'
import { baseOf, feePct, isPoolId, poolPrice, quoteOf } from '../chain/pools.ts'
import { Addr, Change, Empty, Equity, Loading, TokenIcon } from '../ui/bits.tsx'
import { Candles } from '../ui/Candles.tsx'
import { get, useEthUsd, useMarkets, usePool, type Market as M } from '../ui/data.ts'
import { ago, count, price, usd } from '../ui/format.ts'
import { LadderPanel } from '../ui/LadderPanel.tsx'
import { SwapPanel } from '../ui/SwapPanel.tsx'

export default function Market({ id }: { id: string }) {
  if (!isPoolId(id)) return <div className="wrap"><Empty title="That is not a pool id"><Link href="/markets">Back to markets</Link></Empty></div>
  return <Inner key={id} id={id.toLowerCase() as Hex} />
}

function Inner({ id }: { id: Hex }) {
  const { data: pool, error, isPending } = usePool(id)
  const listed = useMarkets().data?.markets.find((m) => m.id === id)
  const single = useQuery({ queryKey: ['markets', 'one', id], enabled: !listed, queryFn: () => get<{ market: M | null }>(`/api/market?id=${id}`), retry: false, staleTime: 30_000 })
  const m = listed ?? single.data?.market
  const eth = useEthUsd().data
  const [tab, setTab] = useState<'ladder' | 'swap'>('ladder')
  useEffect(() => {
    if (pool) document.title = `${baseOf(pool).symbol} ${price(poolPrice(pool))} · OFFORBIT`
    return () => { document.title = 'OFFORBIT: liquidity ladders and crews on Robinhood Chain' }
  }, [pool])

  if (isPending) return <div className="wrap"><Loading rows={9} /></div>
  if (error || !pool) return <div className="wrap"><Empty title="This pool can’t be used here"><p>{error?.message}</p><Link href="/markets">Back to markets</Link></Empty></div>

  const base = baseOf(pool)
  const quote = quoteOf(pool)
  const p = poolPrice(pool)
  const inUsd = quote.symbol === 'USDG' ? p : quote.symbol === 'ETH' && eth ? p * eth : null
  const fee = feePct(pool)
  return (
    <div className="wrap">
      <div className="back-row"><Link href="/markets" className="back">← Markets</Link><Link href={`/terminal/${id}`} className="btn btn-line btn-small">Open in the terminal</Link></div>
      <div className="market-head">
        <TokenIcon symbol={base.symbol} logo={m?.base.logo} size={52} />
        <div>
          <h1>{base.symbol}{base.equity && <Equity />}</h1>
          <p>{base.name}{!isNative(base.address) && <> · <Addr a={base.address} /></>}</p>
        </div>
        <div className="market-price"><output className="num">{price(p)}<em>{quote.symbol}</em></output><p>{inUsd != null && quote.symbol !== 'USDG' && <span className="num">${price(inUsd)}</span>} <Change x={m?.change24h} /> <span className="dim">24h</span></p></div>
      </div>
      <dl className="stats">
        <div><dt>Volume 24h</dt><dd>{usd(m?.volume24h)}</dd></div>
        <div><dt>Liquidity</dt><dd>{usd(m?.liquidity)}</dd></div>
        <div><dt>Traders 24h</dt><dd>{m?.traders24h != null ? count(m.traders24h) : '—'}</dd></div>
        <div><dt>Pool</dt><dd>Uniswap v{pool.venue}, {fee == null ? 'changing fee' : `${fee}%`}</dd></div>
        <div><dt>Opened</dt><dd>{m?.createdAt ? ago(Date.parse(m.createdAt) / 1000) : '—'}</dd></div>
      </dl>
      {m?.traders24h != null && m.traders24h < 10 && <p className="callout">Only {m.traders24h} {m.traders24h === 1 ? 'wallet' : 'wallets'} traded here in the last day. Treat the volume and price with suspicion.</p>}
      {/stock|\binc\b|\bcorp|股票|股份/i.test(base.name) && !base.equity && <p className="callout">This token is named like a company but was not issued by Robinhood. Its price need not follow any real share.</p>}
      <Candles pool={pool} />
      <section className="card">
        <div className="tabs2" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'ladder'} onClick={() => setTab('ladder')}>Ladder</button>
          <button type="button" role="tab" aria-selected={tab === 'swap'} onClick={() => setTab('swap')}>Swap</button>
        </div>
        {tab === 'ladder' ? <LadderPanel pool={pool} /> : <SwapPanel pool={pool} />}
      </section>
    </div>
  )
}
