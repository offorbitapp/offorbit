import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import { formatEther } from 'viem'
import { crewsAbi } from '../chain/abis.ts'
import { CREWS, passPrice } from '../chain/crews.ts'
import { Addr, Btn, Choice, Emblem, Empty, Field, Loading, WalletBtn } from '../ui/bits.tsx'
import { client, useAccount, useCrews, useEthUsd, useRanked } from '../ui/data.ts'
import { ago, amount, count, usd } from '../ui/format.ts'
import { useProtocol } from '../ui/protocol.ts'
import { useTx } from '../ui/tx.tsx'
import { Balance, Stat } from '../ui/viz.tsx'
import { useWallet } from '../ui/wallet.tsx'

export const NotYet = ({ what }: { what: string }) => (
  <Empty title={`${what} is not live yet`}>The contract behind this page has been written and tested, but not deployed to Robinhood Chain. Markets, ladders and swaps already work without it.<p><Link href="/markets" className="btn btn-main">Browse markets</Link></p></Empty>
)

export default function Crews() {
  const { list, loading, error } = useRanked()
  const [view, setView] = useState<'cards' | 'table'>('cards')
  const [only, setOnly] = useState<'all' | 'open' | 'led'>('all')
  const shown = list.map((c, i) => ({ ...c, rank: i + 1 })).filter((c) => only === 'all' || (c.members === 0n) === (only === 'open'))
  const account = useAccount().data
  const { address } = useWallet()
  const eth = useEthUsd().data
  const mine = account && account.crewId > 0n ? list.find((c) => c.id === account.crewId) : null
  const invites = useQuery({
    queryKey: ['invites', address, list.length], enabled: !!CREWS && !!address && !!list.length && account?.crewId === 0n,
    queryFn: async () => (await Promise.all(list.map(async (c) => ((await client.readContract({ address: CREWS!, abi: crewsAbi, functionName: 'invited', args: [c.id, address!] })) ? c : null)))).filter((c) => !!c),
  })
  return (
    <div className="wrap">
      <div className="page-head page-head-row">
        <div><h1>Crews</h1><p>Teams ranked by the ETH and USDG their members have working in Uniswap right now.</p></div>
        {CREWS && !mine && <Link href="/crews/new" className="btn btn-main">Found a crew</Link>}
        {mine && <Link href={`/crews/${mine.id}`} className="btn btn-main">Go to {mine.name}</Link>}
      </div>
      {!CREWS ? <NotYet what="Crews" /> : loading ? <Loading rows={8} /> : error ? <Empty title="Could not read the crews contract">{error.message}</Empty> : (
        <>
          <CrewFigures />
          <Credit />
          {invites.data?.map((c) => <p key={c.id.toString()} className="callout">The captain of <Link href={`/crews/${c.id}`}>{c.name}</Link> invited you. Open the crew to join.</p>)}
          {!list.length ? <Empty title="No crews yet"><p>The first one takes the top of the board by default. Founding costs gas only.</p><Link href="/crews/new" className="btn btn-main">Found the first crew</Link></Empty> : (
            <>
            <div className="bar">
              <Choice label="Which crews" value={only} onChange={setOnly} options={[{ id: 'all', label: 'All' }, { id: 'open', label: 'Open for a captain' }, { id: 'led', label: 'With a captain' }]} />
              <Choice label="View" value={view} onChange={setView} options={[{ id: 'cards', label: 'Cards' }, { id: 'table', label: 'Table' }]} />
            </div>
            {!shown.length ? <Empty title={only === 'led' ? 'No crew has a captain yet' : 'Every crew has a captain'}>{only === 'led' ? 'Buy a pass in an open crew and take command of it.' : 'Found a new one, or join a crew that invites you.'}</Empty> : view === 'cards' ? (
              <>
                <ol className="crew-cards">{shown.map((c) => (
                  <li key={c.id.toString()}><Link href={`/crews/${c.id}`}>
                    <span className="crew-face"><Emblem id={c.id} size={280} /><i className="num">{c.rank}</i>{c.members === 0n && <em>Open</em>}</span>
                    <b>{c.name}</b><small>{c.motto || 'No motto'}</small>
                    <dl><div><dt>Next pass</dt><dd className="num">{amount(passPrice(c.supply, 1n), 18, 4)} ETH</dd></div><div><dt>Members</dt><dd className="num">{count(c.members)}/32</dd></div><div><dt>Pledged</dt><dd className="num">{c.power == null ? '—' : `${amount(c.power, 18, 3)} ETH`}</dd></div></dl>
                  </Link></li>
                ))}</ol>
                <Tape />
              </>
            ) : (
            <div className="split">
              <div className="table-wrap"><table className="table crews">
                <thead><tr><th scope="col">Crew</th><th scope="col" className="r">Pledged</th><th scope="col" className="r c-members">Members</th><th scope="col" className="r c-holders">Pass holders</th><th scope="col" className="r c-next">Next pass</th></tr></thead>
                <tbody>{shown.map((c) => (
                  <tr key={c.id.toString()}>
                    <td><Link href={`/crews/${c.id}`} className="tok-cell"><span className="rank num">{c.rank}</span><Emblem id={c.id} size={48} /><span><b>{c.name}{c.members === 0n && <span className="equity" title="No captain yet. Buy a pass and take command.">open</span>}</b><small>{c.motto || 'No motto'}</small></span></Link></td>
                    <td className="r num">{c.power == null ? '—' : <>{amount(c.power, 18, 3)} ETH<small>{eth ? usd(c.power * eth) : ''}</small></>}</td>
                    <td className="r num c-members">{count(c.members)}<small>of 32</small></td>
                    <td className="r num c-holders">{count(c.holders)}</td>
                    <td className="r num c-next">{amount(passPrice(c.supply, 1n), 18, 4)} ETH<small>{eth ? usd(Number(formatEther(passPrice(c.supply, 1n))) * eth) : ''}</small></td>
                  </tr>
                ))}</tbody>
              </table></div>
              <Tape />
            </div>
            )}
            </>
          )}
        </>
      )}
    </div>
  )
}

function CrewFigures() {
  const p = useProtocol()
  const open = p.crews.length - p.manned.length
  return (
    <dl className="stat-grid">
      <Stat name="Crews" value={count(p.crews.length)}><Balance plain a={p.manned.length} b={open} label={`${p.manned.length} with a captain, ${open} open`} /></Stat>
      <Stat name="Open for a captain" value={count(open)} note={open ? 'Buy a pass, take command' : 'Every crew is led'} />
      <Stat name="Members" value={count(p.members)} note={`${count(BigInt(p.crews.length * 32) - p.members)} seats free`} />
      <Stat name="Liquidity pledged" value={<>{amount(p.power, 18, 3)}<em>ETH</em></>} note={p.eth ? usd(p.power * p.eth) : undefined} />
      <Stat name="Pass volume" value={<>{amount(p.volume, 18, 4)}<em>ETH</em></>} note={`${count(p.swaps)} trades`} />
      <Stat name="Paid to members" value={<>{amount(p.paid, 18, 5)}<em>ETH</em></>} note={<Link href="/stats">All statistics</Link>} />
    </dl>
  )
}

/** Whatever the contract owes this wallet, from any role it has had. */
export function Credit() {
  const account = useAccount().data
  const { write, busy } = useTx()
  if (!account || account.withdrawable === 0n) return null
  return (
    <div className="credit"><p>You have <b className="num">{amount(account.withdrawable, 18, 6)} ETH</b> of crew revenue ready.</p>
      <Btn small kind="main" disabled={busy} onClick={() => write('Withdraw revenue', { address: CREWS!, abi: crewsAbi, functionName: 'withdraw' })}>Withdraw</Btn></div>
  )
}

export function Tape({ crewId }: { crewId?: bigint }) {
  const crews = useCrews().data
  const n = crewId ? Number(crews?.find((c) => c.id === crewId)?.trades ?? 0) : undefined
  const { data } = useQuery({
    queryKey: ['tape', crewId?.toString(), n], enabled: !!CREWS && (!crewId || n != null), refetchInterval: 8000,
    queryFn: async () => {
      const c = { address: CREWS!, abi: crewsAbi } as const
      const total = n ?? Number(await client.readContract({ ...c, functionName: 'tradeCount' }))
      const from = BigInt(Math.max(0, total - 20))
      const rows = crewId ? await client.readContract({ ...c, functionName: 'getCrewTrades', args: [crewId, from, 20n] }) : await client.readContract({ ...c, functionName: 'getTrades', args: [from, 20n] })
      return [...rows].reverse()
    },
  })
  return (
    <section className="card tape"><header className="card-head"><h2>Pass trades</h2></header>
      {!data?.length ? <p className="fine">No trades yet.</p> : <ul>{data.map((t, i) => (
        <li key={`${t.time}-${i}`}><span><Addr a={t.trader} /> {t.isBuy ? 'bought' : 'sold'} {count(t.amount)}{!crewId && <> of <Link href={`/crews/${t.crewId}`}>{crews?.find((c) => c.id === BigInt(t.crewId))?.name ?? `crew ${t.crewId}`}</Link></>}</span><span className="num">{amount(t.value, 18, 5)} ETH<small>{ago(t.time)}</small></span></li>
      ))}</ul>}
    </section>
  )
}

export function NewCrew() {
  const [name, setName] = useState('')
  const [motto, setMotto] = useState('')
  const { write, busy } = useTx()
  const { address } = useWallet()
  const account = useAccount().data
  const next = useCrews().data?.length ?? 0
  const [, go] = useLocation()
  const good = /^[A-Za-z0-9._-]+( [A-Za-z0-9._-]+)*$/.test(name) && name.length >= 3 && name.length <= 24
  const bytes = new TextEncoder().encode(motto).length
  if (!CREWS) return <div className="wrap"><NotYet what="Crews" /></div>
  const taken = account && account.crewId > 0n
  return (
    <div className="wrap narrow">
      <Link href="/crews" className="back">← Crews</Link>
      <div className="page-head"><h1>Found a crew</h1><p>You become captain and get the first pass free. You pay gas and nothing else.</p></div>
      {taken ? <Empty title="You are already in a crew"><Link href={`/crews/${account.crewId}`} className="btn btn-line">Open your crew</Link></Empty> : (
        <form className="card stack form" onSubmit={async (e) => { e.preventDefault(); if (await write(`Founding ${name}`, { address: CREWS!, abi: crewsAbi, functionName: 'found', args: [name, motto] })) go('/crews') }}>
          <div className="preview"><Emblem id={next + 1} size={64} /><div><b>{name || 'Your crew'}</b><small>{motto || 'Your motto'}</small></div></div>
          <Field label="Name" error={name && !good ? '3 to 24 letters, digits, spaces, and . _ -' : null} hint="Permanent, and unique whatever the capitals."><input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} autoComplete="off" /></Field>
          <Field label="Motto" hint="Optional. The captain can change it later." right={<span className="num">{bytes}/120</span>} error={bytes > 120 ? 'Too long' : null}><input value={motto} onChange={(e) => setMotto(e.target.value)} autoComplete="off" /></Field>
          <WalletBtn kind="main" type="submit" disabled={!!address && (!good || bytes > 120 || busy)}>Found {good ? name : 'crew'}</WalletBtn>
        </form>
      )}
    </div>
  )
}
