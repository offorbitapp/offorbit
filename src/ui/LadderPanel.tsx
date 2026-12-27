import { useMemo, useState } from 'react'
import { useLocation } from 'wouter'
import { ADDR, isEth, isNative } from '../chain/addresses.ts'
import { DEFAULT_SLIPPAGE, MAX_STEPS, SHAPES, buildLadder, encodeV3Ladder, encodeV4Ladder, fitV4, matchAmount, snapRange, v4LadderCaps, type Shape } from '../chain/ladder.ts'
import { priceAtTick, tickAtPrice } from '../chain/math.ts'
import { planRange, type Plan } from '../chain/planner.ts'
import { baseOf, loadPool, quoteOf, type Pool } from '../chain/pools.ts'
import { Choice, Field, NumInput, Row, WalletBtn } from './bits.tsx'
import { client, useBalance, useDepth } from './data.ts'
import { amount, parse, plain } from './format.ts'
import { LadderChart } from './LadderChart.tsx'
import { Planner } from './Planner.tsx'
import { useApproval, useTx } from './tx.tsx'
import { useWallet } from './wallet.tsx'

const WIDTHS = [2, 5, 10, 25, 50]
/** ETH kept back when you press Max, so the wallet can still pay for gas. */
const GAS_ROOM = 200_000_000_000_000n
/** Off by default: the paid call behind it has not been proven with a real payment yet. */
const PLANNER = import.meta.env.VITE_PLANNER === '1'

export function LadderPanel({ pool }: { pool: Pool }) {
  const { address } = useWallet()
  const { sendRaw, busy } = useTx()
  const approve = useApproval()
  const [, go] = useLocation()
  const s = pool.key.tickSpacing
  const byPct = (pct: number) => {
    const t = Math.log(1 + pct / 100) / Math.log(1.0001)
    return snapRange(Math.round(pool.tick - t), Math.round(pool.tick + t), s)
  }
  const [range, setRange] = useState<[number, number]>(() => byPct(10))
  const [shape, setShape] = useState<Shape>('core')
  const [steps, setSteps] = useState(16)
  const [text0, setText0] = useState('')
  const [text1, setText1] = useState('')
  const [slip, setSlip] = useState<number>(DEFAULT_SLIPPAGE[pool.venue])
  const [draft, setDraft] = useState<{ which: 'min' | 'max'; text: string } | null>(null)
  const [step, setStep] = useState('')

  const [lower, upper] = range
  const b0 = useBalance(pool.token0.address)
  const b1 = useBalance(pool.token1.address)
  const a0 = parse(text0, pool.token0.decimals) ?? 0n
  const a1 = parse(text1, pool.token1.decimals) ?? 0n
  const span = Math.max(Math.round(Math.max(upper - pool.tick, pool.tick - lower) * 1.18), 12 * s, 60)
  const depth = useDepth(pool, Math.ceil(span / (20 * s)) * 20 * s)

  const ladder = useMemo(() => {
    const l = buildLadder({ pool, lower, upper, count: steps, shape, amount0: a0, amount1: a1 })
    return pool.venue === 4 ? fitV4(pool, l, slip, a0, a1) : l
  }, [pool, lower, upper, steps, shape, a0, a1, slip])
  const cuts = ladder.steps.length
  const live = ladder.steps.filter((x) => x.liquidity > 0n).length
  const need: [bigint, bigint] = pool.venue === 4 && live ? v4LadderCaps(pool, ladder, slip) : [ladder.total0, ladder.total1]
  const only0 = lower >= pool.tick
  const only1 = upper <= pool.tick

  const shown = (tick: number) => {
    const p = priceAtTick(tick, pool.token0.decimals, pool.token1.decimals)
    return pool.flipped ? 1 / p : p
  }
  const [minP, maxP] = [shown(lower), shown(upper)].sort((x, y) => x - y)
  const setPrice = (which: 'min' | 'max', text: string) => {
    setDraft(null)
    const v = Number(text)
    if (!(v > 0)) return
    const t = Math.round(tickAtPrice(pool.flipped ? 1 / v : v, pool.token0.decimals, pool.token1.decimals))
    const other = (which === 'min') !== pool.flipped ? upper : lower
    if (Math.abs(t - other) >= 1) setRange(snapRange(t, other, s))
  }

  /** Moves the same three controls a person would, and nothing else. */
  const applyPlan = (plan: Plan) => {
    setDraft(null)
    setRange(planRange(plan, pool, pool.flipped))
    setSteps(plan.steps)
    setShape(plan.shape)
  }

  const type = (which: 0 | 1, text: string) => {
    const [set, setOther, dec, otherDec] = which === 0 ? [setText0, setText1, pool.token0.decimals, pool.token1.decimals] as const : [setText1, setText0, pool.token1.decimals, pool.token0.decimals] as const
    set(text)
    const v = parse(text, dec)
    if (only0 || only1 || v == null) return
    const m = matchAmount(pool, lower, upper, steps, shape, v, which)
    setOther(m === 0n ? '' : plain(m, otherDec).replace(/(\.\d{6})\d+$/, '$1'))
  }
  const max = (which: 0 | 1) => {
    const t = which === 0 ? pool.token0 : pool.token1
    let v = (which === 0 ? b0.data : b1.data) ?? 0n
    if (isEth(t.address)) v = v > GAS_ROOM ? v - GAS_ROOM : 0n
    type(which, plain(v, t.decimals))
  }

  const short0 = !!address && b0.data != null && a0 > b0.data
  const short1 = !!address && b1.data != null && a1 > b1.data
  const problem = !live ? (a0 === 0n && a1 === 0n ? 'Enter an amount' : 'Too little to fund any step') : short0 ? `Not enough ${pool.token0.symbol}` : short1 ? `Not enough ${pool.token1.symbol}` : null

  async function open() {
    if (!address) return
    const manager = pool.venue === 3 ? ADDR.v3Positions : ADDR.v4Positions
    const sides = [[pool.token0, need[0]], [pool.token1, need[1]]] as const
    try {
      for (const [t, n] of sides) {
        const native = pool.venue === 3 ? isEth(t.address) : isNative(t.address)
        if (native || n === 0n) continue
        setStep(`Allowing ${t.symbol}`)
        // A hair over, because price moves between this approval and the mint.
        if (!(await approve(t.address, t.symbol, manager, (n * 1005n) / 1000n + 1n, pool.venue === 4))) return
      }
      setStep('Opening')
      const now = await loadPool(client, pool.id)
      let l = buildLadder({ pool: now, lower, upper, count: steps, shape, amount0: a0, amount1: a1 })
      if (now.venue === 4) l = fitV4(now, l, slip, a0, a1)
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 600)
      const encode = now.venue === 3 ? encodeV3Ladder : encodeV4Ladder
      const ok = await sendRaw(`Open ${live}-step ladder`, encode(now, l, address, slip, deadline, manager))
      if (ok) { setText0(''); setText1(''); go('/positions') }
    } finally {
      setStep('')
    }
  }

  const base = baseOf(pool)
  const quote = quoteOf(pool)
  const amountField = (which: 0 | 1) => {
    const t = which === 0 ? pool.token0 : pool.token1
    const off = which === 0 ? only1 : only0
    const bal = which === 0 ? b0.data : b1.data
    return (
      <Field key={which} label={t.symbol} error={(which === 0 ? short0 : short1) ? 'More than you hold' : null}
        hint={off ? `Not needed: the whole range is ${(which === 0) === pool.flipped ? 'above' : 'below'} the current price.` : undefined}
        right={bal != null && !off ? <button type="button" className="link" onClick={(e) => { e.preventDefault(); max(which) }}>Max {amount(bal, t.decimals, 4)}</button> : null}>
        <NumInput value={off ? '' : which === 0 ? text0 : text1} disabled={off} onChange={(e) => type(which, e.target.value)} aria-label={`${t.symbol} amount`} />
      </Field>
    )
  }

  return (
    <div className="panel-body">
      <div className="ladder-grid">
        <div>
          <LadderChart pool={pool} ladder={ladder} lower={lower} upper={upper} depth={depth.data} span={span} onRange={(a, b) => setRange(snapRange(a, b, s))} />
          <div className="widths" role="group" aria-label="Range presets">
            {WIDTHS.map((w) => <button key={w} type="button" onClick={() => setRange(byPct(w))}>±{w}%</button>)}
          </div>
        </div>
        <div className="stack">
          {PLANNER && <Planner pool={pool} disabled={busy || !!step} onPlan={applyPlan} />}
          <div className="two">
            <Field label={`Lowest ${base.symbol} price`}><NumInput value={draft?.which === 'min' ? draft.text : plainPrice(minP)} onChange={(e) => setDraft({ which: 'min', text: e.target.value })} onBlur={(e) => draft && setPrice('min', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></Field>
            <Field label="Highest"><NumInput value={draft?.which === 'max' ? draft.text : plainPrice(maxP)} onChange={(e) => setDraft({ which: 'max', text: e.target.value })} onBlur={(e) => draft && setPrice('max', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></Field>
          </div>
          <div>
            <div className="field-top"><span>Shape</span></div>
            <Choice label="Ladder shape" value={shape} options={SHAPES} onChange={setShape} />
            <p className="fine">{SHAPES.find((x) => x.id === shape)!.line}</p>
          </div>
          <Field label="Steps" right={<output className="num">{cuts}{cuts < steps && ` of ${steps}`}</output>} hint={cuts < steps ? 'This pool’s price grid has no room for more in this range.' : undefined}>
            <input type="range" min="1" max={MAX_STEPS} value={steps} onChange={(e) => setSteps(+e.target.value)} />
          </Field>
          <div className="two">{pool.flipped ? [amountField(1), amountField(0)] : [amountField(0), amountField(1)]}</div>
          <dl className="kvs">
            <Row k="Goes into the pool">{live ? [[ladder.total0, pool.token0], [ladder.total1, pool.token1]].filter(([v]) => (v as bigint) > 0n).map(([v, t]) => `${amount(v as bigint, (t as typeof base).decimals)} ${(t as typeof base).symbol}`).join(' + ') : '—'}</Row>
            <Row k="Position NFTs, sent to you">{live || '—'}{live > 0 && live < cuts && <span className="dim"> · {cuts - live} {cuts - live === 1 ? 'step' : 'steps'} left empty</span>}</Row>
            <Row k="Cancel if price moves"><select value={slip} onChange={(e) => setSlip(+e.target.value)} aria-label="Price tolerance">{[10, 25, 50, 100, 200].map((v) => <option key={v} value={v}>{v / 100}%</option>)}</select></Row>
            <Row k="OFFORBIT fee">None</Row>
          </dl>
          <WalletBtn kind="main" disabled={!!problem || busy || !!step} onClick={open}>{step || (busy ? 'Working' : problem ?? `Open ladder in ${base.symbol}/${quote.symbol}`)}</WalletBtn>
          <p className="fine">Minted by Uniswap’s own position manager, straight to your wallet. If {base.symbol} trades outside your range you stop earning fees and hold only one side.</p>
        </div>
      </div>
    </div>
  )
}

const plainPrice = (x: number) => (x >= 1e6 ? x.toFixed(0) : Number(x.toPrecision(6)).toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 18 }))
