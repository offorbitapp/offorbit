import { Link } from 'wouter'
import { Empty, Loading } from '../ui/bits.tsx'
import { ago, amount, count, usd } from '../ui/format.ts'
import { lately, useProtocol, type Step } from '../ui/protocol.ts'
import { Balance, Growth, Shares, Stat } from '../ui/viz.tsx'

const plus = (n: number, digits = 0) => `${n > 0 ? '+' : ''}${n.toLocaleString('en-US', { maximumFractionDigits: digits })} in 24h`

export default function Stats() {
  const p = useProtocol()
  const eth = (x: bigint, digits = 4) => <>{amount(x, 18, digits)}<em>ETH</em></>
  const cash = (x: bigint) => (p.eth ? usd((Number(x) / 1e18) * p.eth) : '')
  const start = p.start ?? 0
  const fig = (steps: Step[]) => <Growth steps={steps} from={start} />
  const buys = p.trades.filter((t) => t.isBuy).length
  const sells = p.trades.length - buys
  const n = p.launched ?? 0
  const led = p.manned.length
  const lead = p.power > 0 ? Math.max(...p.crews.map((c) => c.power ?? 0)) / p.power : null
  const cover = p.held != null && p.owed > 0n ? Number(p.held) / Number(p.owed) : null
  return (
    <div className="wrap">
      <div className="page-head"><h1>Statistics</h1><p>What the two OFFORBIT contracts have recorded since they went live{start ? ` ${ago(start)}` : ''}, and the coins OFFORBIT launched on Pons. Every figure is read from Robinhood Chain when you open this page.</p></div>
      {p.error ? <Empty title="Could not read the contracts">{p.error.message}</Empty> : !p.ready ? <Loading rows={8} /> : (
        <>
          <dl className="stat-grid stat-grid-3">
            <Stat name="Crews" value={count(p.crews.length)} note={plus(lately(p.steps.crews))}>{fig(p.steps.crews)}</Stat>
            <Stat name="Members" value={count(p.members)} note={plus(lately(p.steps.members))}>{fig(p.steps.members)}</Stat>
            <Stat name="Pledged positions" value={count(p.pledges.length)} note={plus(lately(p.steps.pledges))}>{fig(p.steps.pledges)}</Stat>
            <Stat name="Liquidity behind crews" value={<>{amount(p.power, 18, 3)}<em>ETH</em></>} note={p.eth ? usd(p.power * p.eth) : undefined} />
            <Stat name="Pass volume" value={eth(p.volume)} note={`${plus(lately(p.steps.volume), 4).replace(' in', ' ETH in')}`}>{fig(p.steps.volume)}</Stat>
            <Stat name="Coins launched" value={p.launched == null ? '—' : count(n)} note={p.launched == null ? 'Pons list not available now' : plus(lately(p.steps.coins))}>{fig(p.steps.coins)}</Stat>
          </dl>
          <div className="halves">
            <section className="card"><header className="card-head"><h2>Indicators</h2></header>
              <dl className="gauges">
                <Gauge name="Crews with a captain" value={`${led} of ${p.crews.length}`} a={led} b={p.crews.length - led} note={`${p.crews.length - led} are open: buy a pass and take command.`} />
                <Gauge name="Pass buys against sells" value={p.trades.length ? `${buys} to ${sells}` : 'No trades yet'} a={buys} b={sells} note={p.trades.length ? `Across the last ${p.trades.length} trades.` : 'Starts with the first pass trade.'} />
                <Gauge name="Pass money covered" value={cover == null ? 'Nothing owed yet' : `${(cover * 100).toFixed(0)}%`} a={cover == null ? 0 : 1} b={0} note={`The contract holds ${amount(p.held ?? 0n, 18, 5)} ETH. Buying back every pass would take ${amount(p.owed, 18, 5)} ETH.`} />
                <Gauge name="Launched pools locked" value={n ? `${p.locked} of ${n}` : 'No coins yet'} a={p.locked} b={n - p.locked} note={n ? `${usd(p.inPools)} of ETH and USDG sits in launched pools.` : 'Starts with the first launch.'} />
                <Gauge name="Biggest crew’s share" value={lead == null ? 'No pledges yet' : `${(lead * 100).toFixed(0)}%`} a={lead ?? 0} b={lead == null ? 0 : 1 - lead} note="Of all liquidity pledged to crews. Lower means more even." />
              </dl>
            </section>
            <div className="stack">
              <section className="card"><header className="card-head"><h2>Pledged liquidity by crew</h2><Link href="/map" className="link">Open the map</Link></header>
                <Shares empty="No member has pledged a position yet. The first one shows up here." rows={p.manned.map((c) => ({ key: c.id.toString(), name: c.name, value: c.power ?? 0, note: `${amount(c.power ?? 0, 18, 3)} ETH`, href: `/crews/${c.id}` }))} />
              </section>
              <section className="card"><header className="card-head"><h2>Money</h2></header>
                <dl className="kvs">
                  <div className="kv"><dt>Paid to crew members</dt><dd>{eth(p.paid)} <span className="dim">{cash(p.paid)}</span></dd></div>
                  <div className="kv"><dt>Pass trades</dt><dd>{count(p.swaps)}</dd></div>
                  <div className="kv"><dt>Passes held</dt><dd>{count(p.passes)}</dd></div>
                  <div className="kv"><dt>Entries in crew logs</dt><dd>{count(p.posts)}</dd></div>
                </dl>
                <p className="fine">How each figure is counted is in the <Link href="/docs#stats">docs</Link>.</p>
              </section>
            </div>
          </div>
          <p className="fine">Ladders and swaps go straight to Uniswap’s contracts, so the chain cannot tell which ones were made on this site. They are not counted here.</p>
        </>
      )}
    </div>
  )
}

const Gauge = ({ name, value, a, b, note }: { name: string; value: string; a: number; b: number; note: string }) => (
  <div><dt>{name}</dt><dd className="num">{value}</dd><dd><Balance plain a={a} b={b} label={`${name}: ${value}`} /></dd><dd className="fine">{note}</dd></div>
)
