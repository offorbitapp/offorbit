import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useDeferredValue, useState } from 'react'
import { ADDR } from '../chain/addresses.ts'
import { baseOf, feePct, poolPrice, quoteOf, type Pool } from '../chain/pools.ts'
import { encodeSwap, quoteSwap, swapSpender } from '../chain/swap.ts'
import { Choice, Field, NumInput, Row, WalletBtn } from './bits.tsx'
import { client, useBalance } from './data.ts'
import { amount, parse, plain, price } from './format.ts'
import { explain, useApproval, useTx } from './tx.tsx'
import { useWallet } from './wallet.tsx'

export function SwapPanel({ pool }: { pool: Pool }) {
  const { address } = useWallet()
  const { sendRaw, busy } = useTx()
  const approve = useApproval()
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [text, setText] = useState('')
  const [slip, setSlip] = useState(50)
  const [step, setStep] = useState('')
  const base = baseOf(pool)
  const quote = quoteOf(pool)
  const from = side === 'buy' ? quote : base
  const to = side === 'buy' ? base : quote
  const zeroForOne = from.address === pool.key.currency0
  const bal = useBalance(from.address)
  const amountIn = useDeferredValue(parse(text, from.decimals) ?? 0n)

  const q = useQuery({
    queryKey: ['quote', pool.id, side, amountIn.toString()], enabled: amountIn > 0n, refetchInterval: 4000, retry: false, placeholderData: keepPreviousData,
    queryFn: () => quoteSwap(client, pool, zeroForOne, amountIn),
  })
  const out = amountIn > 0n && !q.isError ? q.data?.amountOut : undefined
  const minOut = out != null ? (out * BigInt(10_000 - slip)) / 10_000n : 0n
  const nIn = Number(plain(amountIn, from.decimals))
  const nOut = out != null ? Number(plain(out, to.decimals)) : 0
  const paid = nOut ? (side === 'buy' ? nIn / nOut : nOut / nIn) : null
  const mid = poolPrice(pool)
  const impact = paid ? (side === 'buy' ? paid / mid - 1 : 1 - paid / mid) * 100 : null
  const fee = feePct(pool)
  const lacking = !!address && bal.data != null && amountIn > bal.data
  const problem = amountIn === 0n ? 'Enter an amount' : lacking ? `Not enough ${from.symbol}` : q.isError ? 'No quote for that amount' : out == null || q.isPlaceholderData ? 'Getting a quote' : null

  async function swap() {
    if (!address || out == null) return
    try {
      const spender = swapSpender(pool, zeroForOne)
      if (spender) {
        setStep(`Allowing ${from.symbol}`)
        if (!(await approve(from.address, from.symbol, spender, amountIn, spender === ADDR.universalRouter))) return
      }
      setStep('Swapping')
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 300)
      if (await sendRaw(`Swap ${amount(amountIn, from.decimals)} ${from.symbol}`, encodeSwap(pool, zeroForOne, amountIn, minOut, address, deadline))) setText('')
    } finally {
      setStep('')
    }
  }

  return (
    <div className="panel-body swap">
      <Choice label="Direction" value={side} onChange={(v) => { setSide(v); setText('') }} options={[{ id: 'buy', label: `Buy ${base.symbol}` }, { id: 'sell', label: `Sell ${base.symbol}` }]} />
      <Field label={`You pay in ${from.symbol}`} error={lacking ? 'More than you hold' : null}
        right={bal.data != null ? <button type="button" className="link" onClick={(e) => { e.preventDefault(); const room = from.symbol === 'ETH' ? 200_000_000_000_000n : 0n; setText(plain(bal.data! > room ? bal.data! - room : 0n, from.decimals)) }}>Max {amount(bal.data, from.decimals, 4)}</button> : null}>
        <NumInput value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="get"><span>You get</span><output className="num">{out != null ? amount(out, to.decimals, 6) : '—'} <em>{to.symbol}</em></output></div>
      {q.isError && amountIn > 0n && <p className="bad">{explain(q.error)}</p>}
      <dl className="kvs">
        <Row k="Price paid">{paid ? `${price(paid)} ${quote.symbol}` : '—'}</Row>
        <Row k="Against pool price" title="How far your average price is from the pool price, fee included">{impact == null ? '—' : <span className={impact > 3 ? 'warn' : ''}>{impact.toFixed(2)}% worse</span>}</Row>
        <Row k="Pool fee">{fee == null ? 'Set by the pool' : `${fee}%`}</Row>
        <Row k="You get at least">{out != null ? `${amount(minOut, to.decimals, 6)} ${to.symbol}` : '—'}</Row>
        <Row k="Slippage limit"><select value={slip} onChange={(e) => setSlip(+e.target.value)} aria-label="Slippage limit">{[10, 50, 100, 300, 500].map((v) => <option key={v} value={v}>{v / 100}%</option>)}</select></Row>
      </dl>
      {impact != null && impact > 5 && <p className="bad">This trade is large for the pool. You would lose about {impact.toFixed(1)}% to price movement and fees.</p>}
      <WalletBtn kind="main" disabled={!!problem || busy || !!step} onClick={swap}>{step || problem || `${side === 'buy' ? 'Buy' : 'Sell'} ${base.symbol}`}</WalletBtn>
      <p className="fine">Routed through this one pool by Uniswap’s router. OFFORBIT adds no fee.</p>
    </div>
  )
}
