import { useMutation, useMutationState, useQuery, useQueryClient, type MutationState } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ADDR, txUrl } from '../chain/addresses.ts'
import { SHAPES } from '../chain/ladder.ts'
import { askPaidPlan, type Answer, type Plan } from '../chain/planner.ts'
import { baseOf, poolPrice, quoteOf, type Pool } from '../chain/pools.ts'
import { matchReceipt } from '../chain/receipt.ts'
import { PAY_CAP, PayError, payOnce, usdgOn, type Step } from '../chain/x402.ts'
import { Field, Row, WalletBtn } from './bits.tsx'
import { client, useBalance } from './data.ts'
import { explain } from './tx.tsx'
import { useWallet } from './wallet.tsx'

const DOING: Record<Step, [string, string]> = {
  price: ['Asking for the price', 'Nothing is signed yet.'],
  sign: ['Confirm in your wallet', 'Your wallet shows a transfer of at most $0.01 in USDG to OffRouter. It is a signature, not a transaction, so it needs no ETH. You have about a minute.'],
  answer: ['Waiting for the answer', 'The payment is signed and sent. You do not need to do anything.'],
  confirm: ['Waiting for the payment', 'The payment is waiting for its block. You do not need to sign again.'],
}
type Job = { view: string; run: () => Promise<Answer> }
const percent = (x: number) => `${x < 0 ? '−' : '+'}${Math.abs(x)}%`

/** A sentence in, a filled-in ladder out. It only ever sets the controls below it. */
export function Planner({ pool, disabled, onPlan }: { pool: Pool; disabled: boolean; onPlan: (p: Plan) => void }) {
  const { address, signer, setPicking } = useWallet()
  const usdg = useBalance(ADDR.usdg)
  const queries = useQueryClient()
  const mutationKey = ['plan', pool.id]
  const { mutate } = useMutation({ mutationKey, mutationFn: (job: Job) => job.run(), networkMode: 'always' })
  // Read from the shared cache, not from this component: switching tabs while a call is out must not lose an answer that was paid for.
  const last = useMutationState<MutationState<Answer, Error, Job>>({ filters: { mutationKey } }).at(-1)
  const [view, setView] = useState(last?.variables?.view ?? '')
  const [step, setStep] = useState<Step>('answer')
  const applied = useRef(0)

  const waiting = last?.status === 'pending'
  const error = last?.status === 'error' ? last.error : null
  const open = error instanceof PayError && error.open
  const answer = last?.status === 'success' ? last.data : null
  const poor = !!address && usdg.data != null && usdg.data < PAY_CAP

  useEffect(() => {
    if (!last || !answer?.plan || applied.current === last.submittedAt) return
    applied.current = last.submittedAt
    onPlan(answer.plan)
  }, [last, answer, onPlan])

  function ask() {
    if (!address) return setPicking(true)
    if (disabled || queries.isMutating({ mutationKey })) return
    // A payment that may still count is finished first, with the same signature.
    if (open) return mutate(last!.variables!)
    const text = view.trim()
    if (!text || poor) return
    const pay = payOnce({
      fetch: (...a) => fetch(...a), from: address, token: usdgOn(client), say: setStep,
      sign: async (data) => (await signer()).signTypedData({ account: address, ...data }),
    })
    mutate({ view: text, run: () => askPaidPlan(pay, text, `${baseOf(pool).symbol} / ${quoteOf(pool).symbol}`, Number(poolPrice(pool).toPrecision(6))) })
  }

  return (
    <form className="planner" onSubmit={(e) => { e.preventDefault(); ask() }}>
      <Field label="What do you expect the price to do?" hint={poor && !open ? 'This wallet needs $0.01 in USDG on Robinhood Chain to ask.' : undefined}>
        <input value={view} onChange={(e) => setView(e.target.value)} disabled={waiting || open} maxLength={280} autoComplete="off" placeholder="Chop for a week, small dip first" />
      </Field>
      <WalletBtn kind="line" disabled={waiting || disabled || (!open && (!view.trim() || poor))} onClick={ask}>
        {waiting ? DOING[step][0] : open ? 'Check again, no new payment' : 'Set the ladder for me, $0.01 at most'}
      </WalletBtn>
      <div role="status">
        {waiting && <p className="fine">{DOING[step][1]}</p>}
        {answer && <Result answer={answer} />}
      </div>
      {error && <p className="bad" role="alert">{error instanceof PayError ? error.message : explain(error)}</p>}
      <p className="fine">A model writes this draft and it can be wrong. Check the numbers before you open the ladder.</p>
      <p className="fine">Your sentence, the pair and its price go to OffRouter. The model runs in a sealed enclave. OffRouter’s gateway sees the text in memory while passing it on, and says it does not store it.</p>
    </form>
  )
}

function Result({ answer: { plan, proof } }: { answer: Answer }) {
  const receipt = useQuery({
    queryKey: ['receipt', proof.receipt, proof.sent], enabled: !!proof.receipt && proof.forwarded === 'exact', staleTime: Infinity,
    queryFn: () => matchReceipt((...a) => fetch(...a), proof),
  }).data
  return (
    <>
      {!plan && <p className="bad">The model’s answer was not a usable plan, so nothing was changed.</p>}
      <dl className="kvs">
        {plan && <Row k="Draft">{percent(plan.lower)} to {percent(plan.upper)}, {plan.steps} {plan.steps === 1 ? 'step' : 'steps'}, {SHAPES.find((s) => s.id === plan.shape)!.label}</Row>}
        <Row k="Charged">{proof.charge ? `$${proof.charge}` : 'Not stated'}</Row>
        {proof.forwarded && <Row k="Your request">{proof.forwarded === 'exact' ? 'Passed on unchanged' : `Changed by OffRouter${proof.changes ? `: ${proof.changes}` : ''}`}</Row>}
        {proof.receipt && <Row k="Receipt"><a className="link" href={proof.receipt} target="_blank" rel="noreferrer">View receipt</a></Row>}
        {proof.payment && <Row k="Payment"><a className="link" href={txUrl(proof.payment)} target="_blank" rel="noreferrer">View transaction</a></Row>}
      </dl>
      {receipt === 'same' && <p className="fine">The receipt names the same request this page sent. Its signature is not checked here.</p>}
      {receipt === 'different' && <p className="bad">The receipt names a different request from the one this page sent.</p>}
      <p className="fine">You signed for up to $0.01. OffRouter says it returns the unused part to your wallet, in batches.</p>
    </>
  )
}
