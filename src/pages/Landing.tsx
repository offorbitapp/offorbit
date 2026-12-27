import { useState } from 'react'
import { Link } from 'wouter'
import { CREWS, passPrice } from '../chain/crews.ts'
import { BinLab } from '../ui/BinLab.tsx'
import { Emblem } from '../ui/bits.tsx'
import { useBlock, useEthUsd, useMarkets, useRanked } from '../ui/data.ts'
import { amount, count, price, usd } from '../ui/format.ts'
import { Horizon } from '../ui/Horizon.tsx'
import { useSky, type Sky } from '../ui/sky.ts'
import { TokenBar } from '../ui/Token.tsx'

export default function Landing() {
  const block = useBlock().data
  const eth = useEthUsd().data
  const markets = useMarkets().data
  const { list: crews, loading, error } = useRanked()
  const held = markets?.markets.filter((m) => (m.traders24h ?? 10) >= 10).reduce((a, m) => a + m.liquidity, 0)
  const [beam, setBeam] = useState<number | null>(null)
  const sky = useSky()
  return (
    <>
      <section className="hero">
        <Horizon kind="hero" beams={sky?.beams} onHover={setBeam} />
        <div className="hero-in">
          <h1><span className="line"><span>Put liquidity</span></span> <span className="line"><span>in orbit.</span></span></h1>
          <p>Spread one deposit across many Uniswap price steps on Robinhood Chain, then rank with a crew by what you have working.</p>
          <div className="hero-act"><Link href="/terminal" className="btn btn-main">Open the terminal</Link><Link href="/dashboard" className="btn btn-glass">See the dashboard</Link></div>
          <TokenBar />
        </div>
        {sky && <SkyNote sky={sky} beam={beam} />}
      </section>
      <dl className="hero-stats">
          <div><dt>Block</dt><dd className="num">{block ? count(block) : '—'}</dd></div>
          <div><dt>ETH in USDG</dt><dd className="num">{eth ? price(eth) : '—'}</dd></div>
          <div><dt>Liquidity in listed pools</dt><dd className="num">{held ? usd(held) : '—'}</dd></div>
          <div><dt>Crews</dt><dd className="num">{CREWS && !loading && !error ? count(crews.length) : '—'}</dd></div>
      </dl>
      <BinLab />
      <section className="wrap duo">
        <div>
          <h2>Fly with a crew</h2>
          <p>Up to 32 members pledge the positions they already own. Pledging moves nothing: the NFT stays in your wallet and the crew’s rank counts only the ETH and USDG inside it.</p>
          <p>Each crew sells passes on a fixed curve. Holding one lets you write in its on-chain log. Members split 4% of every pass trade evenly.</p>
          <Link href="/crews" className="btn btn-line">Open the crew board</Link>
        </div>
        {crews.length ? (
          <ol className="top-crews">{crews.slice(0, 5).map((c) => <li key={c.id.toString()}><Link href={`/crews/${c.id}`}><Emblem id={c.id} size={44} /><span><b>{c.name}</b><small>{c.motto || 'No motto'}</small></span><span className="num">{c.power == null ? '—' : `${amount(c.power, 18, 3)} ETH`}</span></Link></li>)}</ol>
        ) : (
          <table className="table plain"><caption>What a pass costs, before the 5% fee</caption><thead><tr><th scope="col">Pass number</th><th scope="col" className="r">ETH</th><th scope="col" className="r">Today</th></tr></thead>
            <tbody>{[1n, 10n, 50n, 100n, 500n].map((n) => <tr key={n.toString()}><td className="num">{count(n + 1n)}</td><td className="r num">{amount(passPrice(n, 1n), 18, 4)}</td><td className="r num">{eth ? usd((Number(passPrice(n, 1n)) / 1e18) * eth) : '—'}</td></tr>)}</tbody></table>
        )}
      </section>
      <section className="wrap facts">
        <h2>What it can and cannot do</h2>
        <dl>
          <div><dt>Hold your positions?</dt><dd>No. Uniswap’s position manager mints them straight to your wallet.</dd></div>
          <div><dt>Charge you?</dt><dd>Ladders, swaps and launches carry no OFFORBIT fee. Pass trades carry 5%: 4% to the crew’s members, 1% to the protocol.</dd></div>
          <div><dt>Change the rules?</dt><dd>No. The contracts have no owner, no pause and no upgrade path.</dd></div>
          <div><dt>Show made-up numbers?</dt><dd>No. Positions, crews and launches are read from the chain. If something cannot be read, you see a dash.</dd></div>
          <div><dt>Protect you from losses?</dt><dd>No. Price can leave your range, coins can go to zero, and these contracts have not had an outside audit.</dd></div>
        </dl>
        <Link href="/docs" className="btn btn-line">Read the docs</Link>
      </section>
    </>
  )
}

function SkyNote({ sky, beam }: { sky: Sky; beam: number | null }) {
  const b = beam == null ? null : sky.bars[beam]
  const sum = (f: (x: Sky['bars'][number]) => boolean) => sky.bars.filter(f).reduce((a, x) => a + x.value, 0)
  return (
    <div className="sky-note glass">
      <p><b>ETH / USDG, live from the pool</b>{b
        ? <span><span className="num">{price(b.low)} to {price(b.high)}</span> holds <span className="num">{usd(b.value)}</span></span>
        : <span><span className="num">{usd(sum((x) => x.high <= sky.now))}</span> waiting to buy below, <span className="num">{usd(sum((x) => x.high > sky.now))}</span> for sale above</span>}</p>
      <small>Each beam is a slice of price. Longer means more resting there.</small>
    </div>
  )
}
