import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'wouter'
import { formatEther, isAddress, zeroAddress } from 'viem'
import { crewsAbi } from '../chain/abis.ts'
import { same } from '../chain/addresses.ts'
import { CREWS, loadPledges, passPrice, type Crew as C } from '../chain/crews.ts'
import { baseOf, quoteOf } from '../chain/pools.ts'
import { cashValueEth } from '../chain/positions.ts'
import { Addr, Btn, Choice, Emblem, Empty, Field, Loading, NumInput, Row, WalletBtn } from '../ui/bits.tsx'
import { client, useAccount, useEthUsd } from '../ui/data.ts'
import { ago, amount, count, short, usd } from '../ui/format.ts'
import { useTx } from '../ui/tx.tsx'
import { useWallet } from '../ui/wallet.tsx'
import { Credit, NotYet, Tape } from './Crews.tsx'

const c = { address: CREWS!, abi: crewsAbi } as const

export default function Crew({ id }: { id: string }) {
  const crewId = /^\d{1,9}$/.test(id) ? BigInt(id) : 0n
  const { data: crew, isPending, error } = useQuery({
    queryKey: ['crew', id], enabled: !!CREWS && crewId > 0n, refetchInterval: 6000, retry: 1,
    queryFn: () => client.readContract({ ...c, functionName: 'getCrew', args: [crewId] }) as Promise<C>,
  })
  if (!CREWS) return <div className="wrap"><NotYet what="Crews" /></div>
  if (isPending && crewId > 0n) return <div className="wrap"><Loading rows={8} /></div>
  if (error || !crew) return <div className="wrap"><Empty title="No crew with that number"><Link href="/crews">Back to crews</Link></Empty></div>
  return <Inner crew={crew} />
}

function Inner({ crew }: { crew: C }) {
  const { address } = useWallet()
  const eth = useEthUsd().data
  const account = useAccount().data
  const { write, busy } = useTx()
  const member = account?.crewId === crew.id
  const captain = same(crew.captain, address)
  const held = useQuery({ queryKey: ['passes', crew.id.toString(), address], enabled: !!address, refetchInterval: 8000, queryFn: () => client.readContract({ ...c, functionName: 'passes', args: [crew.id, address!] }) }).data ?? 0n
  const invited = useQuery({ queryKey: ['invited', crew.id.toString(), address], enabled: !!address && !member, queryFn: () => client.readContract({ ...c, functionName: 'invited', args: [crew.id, address!] }) }).data
  const members = useQuery({ queryKey: ['members', crew.id.toString(), crew.members.toString()], refetchInterval: 15_000, queryFn: () => client.readContract({ ...c, functionName: 'getMembers', args: [crew.id] }) }).data
  const pledges = useQuery({ queryKey: ['pledges', crew.id.toString()], refetchInterval: 30_000, queryFn: () => loadPledges(client, CREWS!, crew.id) }).data
  const power = pledges && eth ? pledges.filter((p) => !p.stale).reduce((a, p) => a + cashValueEth(p, eth), 0) : null
  const adrift = crew.captain === zeroAddress

  return (
    <div className="wrap">
      <Link href="/crews" className="back">← Crews</Link>
      <div className="market-head">
        <Emblem id={crew.id} size={132} />
        <div><h1>{crew.name}</h1><p>{crew.motto || 'No motto'}</p></div>
        <div className="market-price"><output className="num">{power == null ? '—' : amount(power, 18, 4)}<em>ETH pledged</em></output><p className="dim">{power != null && eth ? usd(power * eth) : ''}</p></div>
      </div>
      <dl className="stats">
        <div><dt>Captain</dt><dd>{adrift ? 'None' : <Addr a={crew.captain} />}</dd></div>
        <div><dt>Members</dt><dd>{count(crew.members)} of 32</dd></div>
        <div><dt>Passes</dt><dd>{count(crew.supply)} with {count(crew.holders)} {crew.holders === 1n ? 'holder' : 'holders'}</dd></div>
        <div><dt>Earned for members</dt><dd>{amount(crew.feesEarned, 18, 5)} ETH</dd></div>
        <div><dt>Founded</dt><dd>{ago(crew.foundedAt)}</dd></div>
      </dl>
      <Credit />
      {adrift && <p className="callout">This crew is open: it has no captain. {held > 0n && account?.crewId === 0n ? <Btn small disabled={busy} onClick={() => write('Take command', { ...c, functionName: 'takeCommand', args: [crew.id] })}>Take command</Btn> : 'Buy a pass below, then take command. You can only be in one crew at a time.'}</p>}
      {invited && account?.crewId === 0n && <p className="callout">You are invited. Joining gives you an equal share of the crew’s 4% on every pass trade from now on. <Btn small kind="main" disabled={busy} onClick={() => write(`Join ${crew.name}`, { ...c, functionName: 'join', args: [crew.id] })}>Join {crew.name}</Btn></p>}
      <div className="split split-crew">
        <div className="stack">
          <Log crew={crew} canPost={member || held > 0n} />
          <section className="card"><header className="card-head"><h2>Pledged positions</h2>{member && <Link href="/positions" className="btn btn-line btn-small">Pledge yours</Link>}</header>
            {!pledges ? <Loading rows={3} /> : !pledges.length ? <p className="fine">Nothing pledged yet. Members pledge from their Positions page. The NFT stays in their wallet.</p> : (
              <ul className="rows">{pledges.map((p) => (
                <li key={`${p.venue}-${p.tokenId}`}><span><Link href={`/markets/${p.pool.id}`}>{baseOf(p.pool).symbol}/{quoteOf(p.pool).symbol}</Link> <small>v{p.venue} #{p.tokenId.toString()} by {short(p.owner)}</small></span>
                  <span className="num">{p.stale ? <Btn small disabled={busy} onClick={() => write('Clear sold position', { ...c, functionName: 'unpledge', args: [p.venue, p.tokenId] })}>Sold, clear it</Btn> : eth ? `${amount(cashValueEth(p, eth), 18, 4)} ETH` : '—'}</span></li>
              ))}</ul>
            )}
            <p className="fine">Only the ETH and USDG inside a position count, so a made-up coin cannot raise a crew’s rank.</p>
          </section>
          <section className="card"><header className="card-head"><h2>Members</h2></header>
            {!members ? <Loading rows={3} /> : !members.length ? <p className="fine">Nobody yet. The next captain starts the roster.</p> : <ul className="rows">{members.map((m) => (
              <li key={m.who}><span><Addr a={m.who} /> <small>{same(m.who, crew.captain) ? 'captain, ' : ''}joined {ago(m.joinedAt)}, {count(m.passes)} {m.passes === 1n ? 'pass' : 'passes'}</small></span>
                <span className="num">{captain && !same(m.who, address) ? <><Btn small kind="quiet" disabled={busy} onClick={() => write('Hand over command', { ...c, functionName: 'handOver', args: [m.who] })}>Make captain</Btn><Btn small kind="quiet" disabled={busy} onClick={() => write('Remove member', { ...c, functionName: 'removeMember', args: [m.who] })}>Remove</Btn></> : `${amount(m.pending, 18, 5)} ETH unclaimed`}</span></li>
            ))}</ul>}
            {captain && <Captain crew={crew} />}
            {member && <p className="fine">Leaving moves what you earned to your balance and releases your pledges. <button type="button" className="link" disabled={busy} onClick={() => write(`Leave ${crew.name}`, { ...c, functionName: 'leave' })}>Leave this crew</button></p>}
          </section>
        </div>
        <div className="stack"><Trade crew={crew} held={held} /><Tape crewId={crew.id} /></div>
      </div>
    </div>
  )
}

function Captain({ crew }: { crew: C }) {
  const { write, busy } = useTx()
  const [who, setWho] = useState('')
  const [motto, setMotto] = useState(crew.motto)
  return (
    <div className="stack captain">
      <form className="inline" onSubmit={async (e) => { e.preventDefault(); if (await write('Send invite', { ...c, functionName: 'setInvite', args: [who, true] })) setWho('') }}>
        <Field label="Invite a wallet" hint="They join by signing themselves." error={who && !isAddress(who) ? 'Not a valid address. Check for a typo.' : null}><input value={who} onChange={(e) => setWho(e.target.value.trim())} placeholder="0x…" spellCheck={false} /></Field>
        <Btn type="submit" disabled={!isAddress(who) || busy}>Invite</Btn>
      </form>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); write('Change motto', { ...c, functionName: 'setMotto', args: [motto] }) }}>
        <Field label="Motto"><input value={motto} onChange={(e) => setMotto(e.target.value)} /></Field>
        <Btn type="submit" disabled={motto === crew.motto || new TextEncoder().encode(motto).length > 120 || busy}>Save</Btn>
      </form>
    </div>
  )
}

function Trade({ crew, held }: { crew: C; held: bigint }) {
  const { write, busy } = useTx()
  const eth = useEthUsd().data
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [text, setText] = useState('1')
  const n = /^\d{1,3}$/.test(text) ? BigInt(text) : 0n
  const ok = n > 0n && n <= 500n && (side === 'buy' || (n <= held && n < crew.supply))
  const quote = useQuery({
    queryKey: ['pass-quote', crew.id.toString(), side, text, crew.supply.toString()], enabled: ok, refetchInterval: 4000,
    queryFn: () => client.readContract({ ...c, functionName: side === 'buy' ? 'quoteBuy' : 'quoteSell', args: [crew.id, n] }),
  }).data
  const gross = side === 'buy' ? passPrice(crew.supply, n) : ok ? passPrice(crew.supply - n, n) : 0n
  return (
    <section className="card trade"><header className="card-head"><h2>Passes</h2><span className="fine">You hold {count(held)}</span></header>
      <Curve supply={Number(crew.supply)} change={ok ? Number(n) * (side === 'buy' ? 1 : -1) : 0} />
      <Choice label="Buy or sell passes" value={side} onChange={setSide} options={[{ id: 'buy', label: 'Buy' }, { id: 'sell', label: 'Sell' }]} />
      <Field label="How many" error={side === 'sell' && n > 0n && !ok ? (n > held ? 'More than you hold' : 'The last pass can never be sold') : null}><NumInput inputMode="numeric" value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 3))} /></Field>
      <dl className="kvs">
        <Row k={side === 'buy' ? 'Curve price' : 'Curve value'}>{ok ? `${amount(gross, 18, 6)} ETH` : '—'}</Row>
        <Row k="Fees (5%)">{ok && quote != null ? `${amount(side === 'buy' ? quote - gross : gross - quote, 18, 6)} ETH` : '—'}</Row>
        <Row k={side === 'buy' ? 'You pay' : 'You get'}>{ok && quote != null ? <><b>{amount(quote, 18, 6)} ETH</b> <span className="dim">{eth ? usd(Number(formatEther(quote)) * eth) : ''}</span></> : '—'}</Row>
      </dl>
      <WalletBtn kind="main" disabled={!ok || quote == null || busy} onClick={() => side === 'buy'
        // One percent over the quote covers a trade landing first; the contract sends back what it does not need.
        ? write(`Buy ${n} ${n === 1n ? 'pass' : 'passes'}`, { ...c, functionName: 'buy', args: [crew.id, n], value: (quote! * 101n) / 100n })
        : write(`Sell ${n} ${n === 1n ? 'pass' : 'passes'}`, { ...c, functionName: 'sell', args: [crew.id, n, (quote! * 99n) / 100n] })}>
        {side === 'buy' ? 'Buy' : 'Sell'} {ok ? count(n) : ''} {n === 1n ? 'pass' : 'passes'}
      </WalletBtn>
      <p className="fine">A pass lets you write in the log. It is not a share of anything: its price only depends on how many passes exist, and falls each time someone sells.</p>
    </section>
  )
}

/** Pass price against supply: a straight line, with where this trade starts and ends. */
function Curve({ supply, change }: { supply: number; change: number }) {
  const W = 320, H = 92
  const end = supply + change
  const max = Math.max(20, Math.ceil(Math.max(supply, end) * 1.5))
  const x = (s: number) => (s / max) * W
  const y = (s: number) => H - (s / max) * (H - 10)
  const [a, b] = [Math.min(supply, end), Math.max(supply, end)]
  return (
    <svg viewBox={`0 0 ${W} ${H + 18}`} className="curve" role="img" aria-label={`${supply} passes exist. The next one costs ${amount(passPrice(BigInt(supply), 1n), 18, 5)} ETH before fees.`}>
      <path d={`M0 ${H}L${x(supply)} ${y(supply)}V${H}Z`} fill="#3a1a20" />
      {change !== 0 && <path d={`M${x(a)} ${H}V${y(a)}L${x(b)} ${y(b)}V${H}Z`} fill={change > 0 ? '#A54BD6' : '#D8452F'} />}
      <path d={`M0 ${H}L${W} ${y(max)}`} stroke="#B49FB0" strokeWidth="1.5" fill="none" />
      <circle cx={x(supply)} cy={y(supply)} r="4.5" fill="#E9CAEF" stroke="#160A0C" strokeWidth="2" />
      <text x="0" y={H + 14} className="svg-tick">0 passes</text>
      <text x={W} y={H + 14} textAnchor="end" className="svg-tick">{max}</text>
      <text x="0" y="12" className="svg-tick svg-strong">{supply} exist, next {amount(passPrice(BigInt(supply), 1n), 18, 4)} ETH</text>
    </svg>
  )
}

function Log({ crew, canPost }: { crew: C; canPost: boolean }) {
  const { write, busy } = useTx()
  const { address } = useWallet()
  const [text, setText] = useState('')
  const bytes = new TextEncoder().encode(text).length
  const { data } = useQuery({
    queryKey: ['log', crew.id.toString(), crew.posts.toString()], refetchInterval: 6000,
    queryFn: () => { const from = crew.posts > 60n ? crew.posts - 60n : 0n; return client.readContract({ ...c, functionName: 'getPosts', args: [crew.id, from, 100n] }) },
  })
  return (
    <section className="card log"><header className="card-head"><h2>Log</h2><span className="fine">{count(crew.posts)} {crew.posts === 1n ? 'entry' : 'entries'}, all on chain</span></header>
      {!data ? <Loading rows={3} /> : !data.length ? <p className="fine">Nobody has written anything yet.</p> : (
        <ol tabIndex={0} aria-label="Crew log">{[...data].reverse().map((p, i) => <li key={`${p.time}-${i}`}><p>{p.text}</p><small><Addr a={p.author} name={same(p.author, address) ? 'you' : undefined} /> {ago(p.time)}</small></li>)}</ol>
      )}
      {canPost ? (
        <form className="inline" onSubmit={async (e) => { e.preventDefault(); if (await write('Write to log', { ...c, functionName: 'post', args: [crew.id, text.trim()] })) setText('') }}>
          <Field label="Write an entry" right={<span className="num">{bytes}/280</span>} hint="Public and permanent. Nobody can edit or delete it, including you."><input value={text} onChange={(e) => setText(e.target.value)} maxLength={280} /></Field>
          <Btn type="submit" disabled={!text.trim() || bytes > 280 || busy}>Post</Btn>
        </form>
      ) : <p className="fine">Hold one pass, or be a member, to write here.</p>}
    </section>
  )
}
