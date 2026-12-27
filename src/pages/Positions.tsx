import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { parseAbi } from 'viem'
import { Link } from 'wouter'
import { crewsAbi, erc20Abi } from '../chain/abis.ts'
import { ADDR, EXPLORER } from '../chain/addresses.ts'
import { CREWS } from '../chain/crews.ts'
import { DEFAULT_SLIPPAGE, encodeV3Exit, encodeV4Exit } from '../chain/ladder.ts'
import { priceAtTick } from '../chain/math.ts'
import { baseOf, loadPool, poolPrice, quoteOf, type Pool } from '../chain/pools.ts'
import type { Position } from '../chain/positions.ts'
import { Btn, Empty, Loading, WalletBtn } from '../ui/bits.tsx'
import { inQuote, quoteUsd, useBook } from '../ui/book.ts'
import { client, useAccount, useMarkets } from '../ui/data.ts'
import { amount, count, price, usd } from '../ui/format.ts'
import { busy, fees24h } from '../ui/tokens.ts'
import { useTx } from '../ui/tx.tsx'
import { Balance, Shares, Stat } from '../ui/viz.tsx'
import { useWallet } from '../ui/wallet.tsx'

const both = (pool: Pool, a0: bigint, a1: bigint) =>
  [[a0, pool.token0], [a1, pool.token1]].filter(([a]) => (a as bigint) > 0n).map(([a, t]) => `${amount(a as bigint, (t as Pool['token0']).decimals)} ${(t as Pool['token0']).symbol}`).join(' + ') || '0'

export default function Positions() {
  const { address } = useWallet()
  const b = useBook()
  const { data, isPending, error, refetch, isFetching, v4, retryV4 } = b
  const toUsd = (pool: Pool, v: number) => quoteUsd(pool, v, b.eth)
  const head = <div className="page-head"><h1>Positions</h1><p>Every Uniswap v3 and v4 position your wallet holds on Robinhood Chain, wherever you opened it.</p></div>
  if (!address) return <div className="wrap">{head}<Empty title="Connect to see your positions"><WalletBtn kind="main" /></Empty><Everyone /></div>
  return (
    <div className="wrap">
      {head}
      {isPending ? <Loading rows={6} /> : error && !data ? <Empty title="Could not read your positions">{error.message}<p><Btn onClick={() => refetch()}>Try again</Btn></p></Empty> : (
        <>
          {v4 === 'failed' && <p className="callout">The search for older v4 positions stopped early because the node is busy. All v3 positions are here, along with the v4 ones found so far. <button type="button" className="link" onClick={() => retryV4()}>Continue</button></p>}
          {v4 === 'searching' && <p className="fine list-wait">Still searching the chain for v4 positions.</p>}
          {b.groups.size === 0 ? v4 === 'searching' ? <Loading rows={4} /> : <><Empty title="No open positions"><p>Pick a market and open a ladder. It shows up here as soon as the block lands.</p><Link href="/terminal" className="btn btn-main">Open the terminal</Link></Empty><Everyone /></> : (
            <>
              <dl className="stat-grid">
                <Stat name="In pools" value={usd(b.total)} note={`${b.open.length} position ${b.open.length === 1 ? 'NFT' : 'NFTs'}`} />
                <Stat name="Fees to collect" value={usd(b.fees)} note={b.total > 0 ? `${((b.fees / b.total) * 100).toFixed(2)}% of what is in pools` : undefined} />
                <Stat name="Earning now" value={`${b.live} of ${b.open.length}`}><Balance plain a={b.live} b={b.open.length - b.live} label={`${b.live} in range, ${b.open.length - b.live} out of range`} /></Stat>
                <Stat name="Value in range" value={usd(b.liveValue)} note={b.total > 0 ? `${((b.liveValue / b.total) * 100).toFixed(0)}% of the total` : undefined} />
              </dl>
              <div className="halves">
                <section className="card"><header className="card-head"><h2>By pool</h2></header><Shares empty="Nothing priced in ETH or USDG." rows={b.pools.map((p) => ({ key: p.pool.id, name: p.name, value: p.value, note: usd(p.value), href: `/terminal/${p.pool.id}` }))} /></section>
                <section className="card"><header className="card-head"><h2>By token</h2></header><Shares empty="Nothing priced in ETH or USDG." rows={b.tokens.map((t) => ({ key: t.key, name: t.symbol, value: t.value, note: usd(t.value) }))} /></section>
              </div>
              {[...b.groups.values()].map((list) => <Group key={list[0].pool.id} list={list} toUsd={toUsd} fetching={isFetching} />)}
            </>
          )}
          {b.spent > 0 && <p className="fine">{b.spent} empty {b.spent === 1 ? 'position NFT is' : 'position NFTs are'} not shown. {b.spent === 1 ? 'It holds' : 'They hold'} no tokens and no fees.</p>}
        </>
      )}
    </div>
  )
}

/** What the whole chain has open, for anyone who has nothing of their own to look at. */
function Everyone() {
  const { data } = useQuery({
    queryKey: ['nfts'], refetchInterval: 20_000,
    queryFn: async () => {
      const [v3, next] = await Promise.all([
        client.readContract({ address: ADDR.v3Positions, abi: erc20Abi, functionName: 'totalSupply' }),
        client.readContract({ address: ADDR.v4Positions, abi: parseAbi(['function nextTokenId() view returns (uint256)']), functionName: 'nextTokenId' }),
      ])
      return { v3, v4: next - 1n }
    },
  })
  const markets = useMarkets().data?.markets.filter(busy)
  return (
    <section className="everyone"><h2>Across Robinhood Chain</h2>
      <dl className="stat-grid">
        <Stat name="Uniswap v3 position NFTs" value={data ? count(data.v3) : '—'} note="In existence now" />
        <Stat name="Uniswap v4 position NFTs" value={data ? count(data.v4) : '—'} note="Ever minted" />
        <Stat name="Liquidity in listed pools" value={markets ? usd(markets.reduce((a, m) => a + m.liquidity, 0)) : '—'} note={markets ? `${markets.length} pools` : undefined} />
        <Stat name="Fees paid, 24 hours" value={markets ? usd(markets.reduce((a, m) => a + (fees24h(m) ?? 0), 0)) : '—'} note="By traders, to positions like these" />
      </dl>
    </section>
  )
}

export function Group({ list, toUsd, fetching }: { list: Position[]; toUsd: (pool: Pool, v: number) => number | null; fetching: boolean }) {
  const pool = list[0].pool
  const { address } = useWallet()
  const { sendRaw, write, busy } = useTx()
  const account = useAccount().data
  const [picked, setPicked] = useState<Set<bigint>>(new Set())
  const flip = pool.flipped
  const rows = [...list].sort((a, b) => (a.lower - b.lower) * (flip ? -1 : 1))
  const chosen = picked.size ? rows.filter((p) => picked.has(p.tokenId)) : rows
  const total = (f: 'amount0' | 'amount1' | 'fees0' | 'fees1', of = rows) => of.reduce((a, p) => a + p[f], 0n)
  const value = inQuote(pool, total('amount0'), total('amount1'))
  const fees = inQuote(pool, total('fees0'), total('fees1'))
  const shown = (t: number) => { const p = priceAtTick(t, pool.token0.decimals, pool.token1.decimals); return flip ? 1 / p : p }
  const top = Math.max(...rows.map((p) => inQuote(pool, p.amount0, p.amount1)), 1e-30)
  const pledged = new Set(account?.pledges.filter((x) => x.venue === pool.venue).map((x) => x.tokenId))
  const q = quoteOf(pool).symbol

  async function exit(mode: 'close' | 'collect') {
    const now = await loadPool(client, pool.id)
    const enc = pool.venue === 3 ? encodeV3Exit : encodeV4Exit
    const manager = pool.venue === 3 ? ADDR.v3Positions : ADDR.v4Positions
    // Forty burns fit comfortably in one transaction; anything beyond that goes in the next.
    const batch = chosen.slice(0, 40)
    const ok = await sendRaw(mode === 'close' ? `Close ${batch.length} ${batch.length === 1 ? 'position' : 'positions'}` : 'Collect fees',
      enc(now, batch, address!, mode, Math.max(DEFAULT_SLIPPAGE[pool.venue], 50), BigInt(Math.floor(Date.now() / 1000) + 600), manager))
    if (ok) setPicked(new Set())
  }
  const togglePledge = (p: Position) =>
    write(pledged.has(p.tokenId) ? 'Withdraw pledge' : 'Pledge position', {
      address: CREWS!, abi: crewsAbi, functionName: pledged.has(p.tokenId) ? 'unpledge' : 'pledge', args: [p.venue, p.tokenId],
    })

  return (
    <section className="card">
      <header className="card-head">
        <div><h2><Link href={`/markets/${pool.id}`}>{baseOf(pool).symbol} / {q}</Link></h2><p className="fine">Uniswap v{pool.venue} · now {price(poolPrice(pool))}</p></div>
        <div className="card-actions">
          <Btn small disabled={busy || fetching || total('fees0', chosen) + total('fees1', chosen) === 0n} onClick={() => exit('collect')}>Collect fees</Btn>
          <Btn small kind="hot" disabled={busy} onClick={() => exit('close')}>{picked.size ? `Close ${picked.size}` : rows.length > 1 ? `Close all ${Math.min(rows.length, 40)}` : 'Close'}</Btn>
        </div>
      </header>
      <dl className="kvs kvs-wide">
        <div className="kv"><dt>Holds</dt><dd>{both(pool, total('amount0'), total('amount1'))} <span className="dim">{usd(toUsd(pool, value))}</span></dd></div>
        <div className="kv"><dt>Fees</dt><dd>{both(pool, total('fees0'), total('fees1'))} <span className="dim">{usd(toUsd(pool, fees))}</span></dd></div>
      </dl>
      <ul className="pos-list">
        {rows.map((p) => {
          const live = p.liquidity > 0n && pool.tick >= p.lower && pool.tick < p.upper
          const lo = Math.min(shown(p.lower), shown(p.upper))
          const hi = Math.max(shown(p.lower), shown(p.upper))
          const v = inQuote(pool, p.amount0, p.amount1)
          return (
            <li key={p.tokenId.toString()} className={live ? 'live' : ''}>
              <label className="check"><input type="checkbox" checked={picked.has(p.tokenId)} onChange={() => setPicked((s) => { const n = new Set(s); if (!n.delete(p.tokenId)) n.add(p.tokenId); return n })} aria-label={`Select position ${p.tokenId}`} /></label>
              <span className="num pos-range">{price(lo)} to {price(hi)}{live && <em>earning</em>}</span>
              <span className="pos-bar"><i style={{ width: `${(v / top) * 100}%`, background: live ? '#E9CAEF' : lo > poolPrice(pool) ? '#A54BD6' : '#D8452F' }} /></span>
              <span className="num pos-hold">{both(pool, p.amount0, p.amount1)}</span>
              <a className="addr" href={`${EXPLORER}/token/${pool.venue === 3 ? ADDR.v3Positions : ADDR.v4Positions}/instance/${p.tokenId}`} target="_blank" rel="noreferrer">#{p.tokenId.toString()}</a>
              {CREWS && account && account.crewId > 0n && <Btn small kind="quiet" disabled={busy} onClick={() => togglePledge(p)}>{pledged.has(p.tokenId) ? 'Unpledge' : 'Pledge'}</Btn>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
