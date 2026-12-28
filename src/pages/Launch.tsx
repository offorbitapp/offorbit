import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import { bytesToHex, isAddress, parseEventLogs, zeroAddress, type Address } from 'viem'
import { launchAbi } from '../chain/abis.ts'
import { ADDR, same } from '../chain/addresses.ts'
import { ponsPage } from '../chain/pons.ts'
import { loadToken, type Token } from '../chain/pools.ts'
import { lineOf } from '../data/coins.ts'
import { Addr, Btn, Choice, Empty, Equity, Field, Loading, NumInput, Row, TokenIcon, WalletBtn } from '../ui/bits.tsx'
import { client, useBalance, useEthUsd, useMarkets } from '../ui/data.ts'
import { ago, amount, count, parse, price, usd } from '../ui/format.ts'
import { PAD, useLaunches, usePonsCoins } from '../ui/protocol.ts'
import { useApproval, useTx } from '../ui/tx.tsx'
import { useWallet } from '../ui/wallet.tsx'
import { NotYet } from './Crews.tsx'

const size = (s: string) => new TextEncoder().encode(s).length

export default function Launch() {
  // offorbit.app/launch#coins opens the coins straight away, so a post can link to them.
  const [tab, setTab] = useState<'new' | 'board'>(() => location.hash === '#coins' ? 'board' : 'new')
  const show = (next: 'new' | 'board') => { setTab(next); history.replaceState(history.state, '', next === 'board' ? '#coins' : location.pathname) }
  return (
    <div className="wrap">
      <div className="page-head"><h1>Launch</h1><p>One transaction makes a fixed-supply coin and opens its Uniswap v3 pool, paired with ETH, USDG or any token here.</p></div>
      {!PAD ? <NotYet what="Launch" /> : <><div className="bar"><Choice label="View" value={tab} onChange={show} options={[{ id: 'new', label: 'Launch a coin' }, { id: 'board', label: 'Launched coins' }]} /></div>{tab === 'new' ? <Form /> : <Board />}</>}
    </div>
  )
}

function Form() {
  const { address } = useWallet()
  const { write, busy } = useTx()
  const approve = useApproval()
  const [, go] = useLocation()
  const eth = useEthUsd().data
  const stocks = (useMarkets().data?.markets ?? []).filter((m) => m.base.equity).filter((m, i, all) => all.findIndex((x) => x.base.address === m.base.address) === i).slice(0, 6)
  const [f, setF] = useState({ name: '', symbol: '', supply: '1000000000', image: '', note: '', seed: '' })
  const [bps, setBps] = useState(10_000)
  const [fee, setFee] = useState(10_000)
  const [lock, setLock] = useState(true)
  const [pairAt, setPairAt] = useState<Address>(zeroAddress)
  const [custom, setCustom] = useState('')
  const [step, setStep] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const pair = useQuery({ queryKey: ['token', pairAt], queryFn: () => loadToken(client, pairAt), retry: false })
  const token: Token | undefined = pair.data
  const bal = useBalance(token?.address).data
  const seed = token ? parse(f.seed, token.decimals) ?? 0n : 0n
  const supply = /^\d{1,13}$/.test(f.supply) ? BigInt(f.supply) : 0n
  const inPool = (Number(supply) * bps) / 10_000
  const open = seed > 0n && inPool > 0 && token ? Number(seed) / 10 ** token.decimals / inPool : null
  const rate = token?.symbol === 'USDG' ? 1 : token?.symbol === 'ETH' ? eth : undefined

  const problem =
    size(f.name.trim()) < 1 || size(f.name.trim()) > 48 ? 'Name it (up to 48 characters)' : size(f.symbol.trim()) < 1 || size(f.symbol.trim()) > 12 ? 'Add a symbol (up to 12 characters)'
    : supply < 1n || supply > 1_000_000_000_000n ? 'Supply must be 1 to 1 trillion' : f.image && !/^(https|ipfs):\/\//.test(f.image) ? 'Image link must start with https:// or ipfs://'
    : size(f.image) > 200 ? 'Image link is too long' : size(f.note) > 280 ? 'Note is too long' : pair.isError ? 'That pair token cannot be read' : seed === 0n ? `Enter how much ${token?.symbol ?? ''} to seed`
    : address && bal != null && seed > bal ? `Not enough ${token?.symbol}` : null

  async function submit() {
    if (!token || !address) return
    try {
      const native = pairAt === zeroAddress
      if (!native) { setStep(`Allowing ${token.symbol}`); if (!(await approve(pairAt, token.symbol, PAD!, seed, false))) return }
      setStep('Launching')
      const r = await write(`Launch ${f.symbol.trim()}`, {
        address: PAD!, abi: launchAbi, functionName: 'launch', value: native ? seed : 0n,
        args: [{ name: f.name.trim(), symbol: f.symbol.trim(), supply: supply * 10n ** 18n, poolBps: BigInt(bps), pair: pairAt, pairAmount: seed, fee, lock, image: f.image.trim(), note: f.note.trim(), salt: bytesToHex(crypto.getRandomValues(new Uint8Array(32))) }],
      })
      const [log] = r ? parseEventLogs({ abi: launchAbi, eventName: 'Launched', logs: r.logs }) : []
      if (log) go(`/markets/${log.args.pool.toLowerCase()}`)
    } finally { setStep('') }
  }

  return (
    <div className="split split-form">
      <section className="card stack form">
        <div className="two"><Field label="Name"><input value={f.name} onChange={set('name')} autoComplete="off" /></Field><Field label="Symbol"><input value={f.symbol} onChange={set('symbol')} autoComplete="off" /></Field></div>
        <Field label="Total supply" hint="Fixed forever. The coin has no mint function and no owner."><NumInput inputMode="numeric" value={f.supply} onChange={(e) => setF((x) => ({ ...x, supply: e.target.value.replace(/\D/g, '') }))} /></Field>
        <div><div className="field-top"><span>Pair it with</span></div>
          <div className="picks">
            {[{ a: zeroAddress, s: 'ETH', l: null, e: false }, { a: ADDR.usdg, s: 'USDG', l: null, e: false }, ...stocks.map((m) => ({ a: m.base.address, s: m.base.symbol, l: m.base.logo, e: true }))].map((o) => (
              <button key={o.a} type="button" aria-pressed={same(pairAt, o.a)} onClick={() => { setPairAt(o.a as Address); setCustom('') }}><TokenIcon symbol={o.s} logo={o.l} size={20} />{o.s}{o.e && <Equity />}</button>
            ))}
          </div>
        </div>
        <Field label="Or any token address" error={custom && !isAddress(custom) ? 'Not an address' : pair.isError ? 'No token at that address' : null}><input value={custom} placeholder="0x…" spellCheck={false} onChange={(e) => { const v = e.target.value.trim(); setCustom(v); if (isAddress(v)) setPairAt(v) }} /></Field>
        <Field label={`${token?.symbol ?? 'Pair'} into the pool`} right={bal != null ? <span className="num">You hold {amount(bal, token!.decimals, 4)}</span> : null}><NumInput value={f.seed} onChange={set('seed')} /></Field>
        <div className="two">
          <div><div className="field-top"><span>Supply into the pool</span></div><Choice label="Share of supply into the pool" value={bps} onChange={setBps} options={[8000, 9000, 10000].map((id) => ({ id, label: `${id / 100}%` }))} /><p className="fine">{bps === 10_000 ? 'Nothing is held back.' : `You keep ${100 - bps / 100}%, and buyers can see that.`}</p></div>
          <div><div className="field-top"><span>Pool fee</span></div><Choice label="Pool fee" value={fee} onChange={setFee} options={[{ id: 3000, label: '0.3%' }, { id: 10_000, label: '1%' }]} /><p className="fine">Paid by traders to the liquidity position.</p></div>
        </div>
        <Field label="Image link (optional)"><input value={f.image} onChange={set('image')} placeholder="https://" spellCheck={false} /></Field>
        <Field label="Note (optional)" right={<span className="num">{size(f.note)}/280</span>}><input value={f.note} onChange={set('note')} /></Field>
      </section>
      <section className="card stack sticky"><header className="card-head"><h2>What this makes</h2></header>
        <dl className="kvs">
          <Row k="Opening price">{open ? `${price(open)} ${token!.symbol}` : '—'}</Row>
          <Row k="Value of all coins">{open && rate ? usd(open * Number(supply) * rate) : '—'}</Row>
          <Row k="Pool starts with">{open && rate ? usd((Number(seed) / 10 ** token!.decimals) * rate * 2) : '—'}</Row>
          <Row k="Launch fee">None, only gas</Row>
        </dl>
        <label className="check big"><input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /><span><b>Lock the liquidity forever</b><small>{lock ? 'Nobody can withdraw it, including you and OFFORBIT. You can still collect its trading fees.' : 'You keep the position and can withdraw the liquidity at any time. The board will show it as unlocked.'}</small></span></label>
        <WalletBtn kind="main" disabled={!!problem || busy || !!step} onClick={submit}>{step || problem || `Launch ${f.symbol.trim()}`}</WalletBtn>
        <p className="fine">Do not launch a coin under a name or brand that belongs to someone else.</p>
      </section>
    </div>
  )
}

const PONS_NOTE = / A meme coin launched by OFFORBIT.*$/s

function Board() {
  return <div className="stack boards"><Memes /><Others /></div>
}

function Memes() {
  const { data, isPending, error } = usePonsCoins()
  const eth = useEthUsd().data
  const value = (x: number) => (eth ? usd(x * eth) : `${amount(x, 18, 3)} ETH`)
  return (
    <section>
      <header className="board-head"><h2>Launched by OFFORBIT{data?.length ? <span className="num">{data.length}</span> : null}</h2><p>Meme coins made for fun and launched on Pons, with no promise of value. None of them is the $OFFORBIT token.</p></header>
      {isPending ? <Loading rows={6} /> : !data ? <Empty title="Could not read the coins on Pons">{error?.message}</Empty> : !data.length ? <Empty title="No coin found">The Pons factory lists no launch from our wallet right now.</Empty> : (
        <ul className="memes">{data.map((c) => (
          <li key={c.token} className="card">
            {/* Our own small copy first. The coin's on-chain picture steps in if that is missing. */}
            <img src={`/coins/${c.symbol.toLowerCase()}.webp`} alt="" width={320} height={320} loading="lazy" referrerPolicy="no-referrer" onError={(e) => { if (e.currentTarget.src !== c.logo) e.currentTarget.src = c.logo }} />
            <h3>{c.symbol}<small>{c.name}</small></h3>
            <p>{c.note.replace(PONS_NOTE, '') || lineOf(c.symbol)}</p>
            <dl className="kvs">
              <Row k="Market value">{value(c.cap)}</Row>
              <Row k="ETH bought in">{amount(c.holds, 18, 5)}</Row>
              <Row k="Liquidity">{c.locked ? 'Locked' : 'Not locked'}</Row>
            </dl>
            <a className="btn btn-glass btn-small" href={ponsPage(c.token)} target="_blank" rel="noreferrer">Trade on Pons</a>
          </li>
        ))}</ul>
      )}
    </section>
  )
}

function Others() {
  const { address } = useWallet()
  const { write, busy } = useTx()
  const { data, isPending, error } = useLaunches()
  if (isPending) return <Loading rows={6} />
  if (error) return <Empty title="Could not read the launch contract">{error.message}</Empty>
  return (
    <section>
      <header className="board-head"><h2>Launched by everyone</h2><p>{data.length ? 'Coins made with the form on this page.' : 'No one has used the form on this page yet. The first coin will be listed here with its real pool split and lock.'}</p></header>
      <ul className="board">{data.map((l) => (
      <li key={l.coin} className="card">
        <header><TokenIcon symbol={l.token.symbol} logo={l.image.startsWith('https://') ? l.image : null} size={40} /><div><h2><Link href={`/markets/${l.pool.toLowerCase()}`}>{l.token.symbol}</Link></h2><small>{l.token.name}</small></div><span className={l.locked ? 'lock' : 'lock lock-off'}>{l.locked ? 'Locked' : 'Unlocked'}</span></header>
        {l.note && <p>{l.note}</p>}
        <dl className="kvs">
          <Row k="Into the pool">{((Number(l.seededCoin) / Number(l.supply)) * 100).toFixed(1)}% of {count(l.supply / 10n ** 18n)}</Row>
          <Row k="Seeded with">{amount(l.seededPair, l.quote.decimals)} {l.quote.symbol}</Row>
          <Row k="By"><Addr a={l.creator} /> <span className="dim">{ago(l.time)}</span></Row>
        </dl>
        {l.locked && same(l.feeRecipient, address) && <Btn small disabled={busy} onClick={() => write('Collect pool fees', { address: PAD!, abi: launchAbi, functionName: 'collect', args: [l.id] })}>Collect trading fees</Btn>}
      </li>
    ))}</ul>
    </section>
  )
}
