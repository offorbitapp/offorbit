import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, type Abi, type Address, type Hash, type TransactionReceipt } from 'viem'
import { erc20Abi, permit2Abi } from '../chain/abis.ts'
import { ADDR, txUrl } from '../chain/addresses.ts'
import type { TxRequest } from '../chain/ladder.ts'
import { client, rememberV4 } from './data.ts'
import { useWallet } from './wallet.tsx'

const WORDS: Record<string, string> = {
  NameTaken: 'Another crew already has that name.',
  BadName: 'Names are 3 to 24 characters: letters, digits, spaces, and . _ -',
  BadText: 'That text is too long, or has a line break in it.',
  AlreadyInCrew: 'You are already in a crew. Leave it before joining or founding another.',
  NotInCrew: 'That address is not in this crew.',
  NotCaptain: 'Only the captain can do that.',
  NotInvited: 'You need an invite from the captain to join.',
  CrewFull: 'This crew has all 32 members.',
  HandOverFirst: 'Hand the crew to another member before you leave.',
  HasCaptain: 'This crew already has a captain.',
  NotEnoughPasses: 'You do not hold enough passes for that.',
  LastPass: 'The last pass can never be sold.',
  Underpaid: 'The price moved up before your order landed. Try again with the new quote.',
  PayoutTooLow: 'The price moved down before your order landed. Try again with the new quote.',
  TooSoon: 'Wait five seconds between posts.',
  TooManyPledges: 'You can pledge 8 positions at most.',
  AlreadyPledged: 'That position is already pledged.',
  NotYours: 'That does not belong to this wallet.',
  NothingToWithdraw: 'There is nothing to withdraw yet.',
  BadSplit: 'At least 80% of the supply has to go into the pool.',
  BadPair: 'The paired token is not a contract on Robinhood Chain.',
  BadPrice: 'Those two amounts give a price Uniswap cannot represent.',
  PoolTampered: 'A pool for this coin was opened at a different price. Try again.',
}

/** Turn any failure into one sentence a person can act on. */
export function explain(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return 'You declined it in your wallet. Nothing was sent.'
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError)
    if (r instanceof ContractFunctionRevertedError) {
      const name = r.data?.errorName
      if (name && WORDS[name]) return WORDS[name]
      if (r.reason) return reason(r.reason)
    }
    return reason(`${e.shortMessage} ${e.details ?? ''}`)
  }
  if ((e as { code?: number })?.code === 4001) return 'You declined it in your wallet. Nothing was sent.'
  return e instanceof Error ? reason(e.message) : 'Something went wrong. Nothing was sent.'
}

function reason(text: string): string {
  if (/insufficient funds|exceeds the balance|OutOfFund/i.test(text)) return 'This wallet does not have enough ETH for the amount plus gas.'
  if (/Too little received|V4TooLittleReceived|0x8b063d73|STF.*min/i.test(text)) return 'The price moved past your limit. Nothing was swapped.'
  if (/Price slippage check|MaximumAmountExceeded|MinimumAmountInsufficient|0x31e30ad0|0x12bacdd3/i.test(text)) return 'The pool price moved past your limit. Nothing was deposited or withdrawn.'
  if (/\bSTF\b|TRANSFER_FROM_FAILED|transfer amount exceeds/i.test(text)) return 'The token transfer failed. Check your balance and approval.'
  if (/Transaction too old|DeadlinePassed/i.test(text)) return 'It waited too long to be signed. Try again.'
  if (/User rejected|denied/i.test(text)) return 'You declined it in your wallet. Nothing was sent.'
  if (/HTTP (error|request failed)|Unknown state|historical state|rate limit|too many requests|timed out|internal error/i.test(text)) return 'The network node did not answer properly. Check your wallet’s activity, then try again.'
  return text.replace(/\s+/g, ' ').trim().slice(0, 180)
}

type Note = { id: number; title: string; state: 'sign' | 'wait' | 'done' | 'fail'; hash?: Hash; detail?: string }
type Run = (title: string, send: (from: Address) => Promise<Hash>) => Promise<TransactionReceipt | null>
type WriteArgs = { address: Address; abi: Abi | readonly unknown[]; functionName: string; args?: readonly unknown[]; value?: bigint }
type Ctx = {
  busy: boolean
  /** Check, sign, and wait for a raw transaction. */
  sendRaw: (title: string, tx: TxRequest) => Promise<TransactionReceipt | null>
  /** The same for a contract call, with its custom errors decoded. */
  write: (title: string, call: WriteArgs) => Promise<TransactionReceipt | null>
}
const TxContext = createContext<Ctx>(null!)
export const useTx = () => use(TxContext)

export function TxProvider({ children }: { children: ReactNode }) {
  const [notes, setNotes] = useState<Note[]>([])
  const [busy, setBusy] = useState(false)
  const next = useRef(1)
  const { signer, address, setPicking } = useWallet()
  const queries = useQueryClient()
  const patch = useCallback((id: number, p: Partial<Note>) => setNotes((l) => l.map((n) => (n.id === id ? { ...n, ...p } : n))), [])
  const drop = useCallback((id: number) => setNotes((l) => l.filter((n) => n.id !== id)), [])

  const run = useCallback<Run>(
    async (title, send) => {
      if (!address) {
        setPicking(true)
        return null
      }
      const id = next.current++
      setBusy(true)
      setNotes((l) => [...l.slice(-3), { id, title, state: 'sign' }])
      try {
        const hash = await send(address)
        patch(id, { state: 'wait', hash })
        const receipt = await client.waitForTransactionReceipt({ hash, timeout: 90_000 })
        if (receipt.status !== 'success') throw new Error('The transaction was mined but reverted. Only gas was spent.')
        rememberV4(address, receipt.logs)
        patch(id, { state: 'done' })
        setTimeout(() => drop(id), 9000)
        // Refresh in the background: the slowest read must not hold up the next step.
        void queries.invalidateQueries({ predicate: (q) => !['markets', 'candles', 'v4-search'].includes(String(q.queryKey[0])) })
        return receipt
      } catch (e) {
        console.error(e)
        patch(id, { state: 'fail', detail: explain(e) })
        return null
      } finally {
        setBusy(false)
      }
    },
    [address, drop, patch, queries, setPicking],
  )

  const value = useMemo<Ctx>(
    () => ({
      busy,
      sendRaw: (title, tx) =>
        run(title, async (from) => {
          const w = await signer()
          await client.call({ account: from, ...tx })
          return w.sendTransaction({ ...tx, account: from, chain: w.chain })
        }),
      write: (title, call) =>
        run(title, async (from) => {
          const w = await signer()
          const { request } = await client.simulateContract({ account: from, ...call } as never)
          return w.writeContract(request as never)
        }),
    }),
    [busy, run, signer],
  )

  return (
    <TxContext value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        <AnimatePresence>
          {notes.map((n) => (
            <motion.div key={n.id} layout className={`toast toast-${n.state}`} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.22 }}>
              <div>
                <strong>{n.title}</strong>
                <p>{n.state === 'sign' ? 'Checked. Confirm it in your wallet.' : n.state === 'wait' ? 'Sent. Waiting for the block.' : n.state === 'done' ? 'Confirmed on Robinhood Chain.' : n.detail}</p>
                {n.hash && <a href={txUrl(n.hash)} target="_blank" rel="noreferrer">View transaction</a>}
              </div>
              <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => drop(n.id)}>×</button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </TxContext>
  )
}

/** Approvals are for the exact amount, plus a hair for rounding. Never unlimited. */
export function useApproval() {
  const { write } = useTx()
  const { address } = useWallet()
  return useCallback(
    async (token: Address, symbol: string, spender: Address, need: bigint, permit2: boolean): Promise<boolean> => {
      if (!address || need === 0n) return true
      const target = permit2 ? ADDR.permit2 : spender
      const have = await client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [address, target] })
      if (have < need) {
        const ok = await write(`Allow ${symbol}`, { address: token, abi: erc20Abi, functionName: 'approve', args: [target, need] })
        if (!ok) return false
      }
      if (permit2) {
        const [amount, expiration] = await client.readContract({ address: ADDR.permit2, abi: permit2Abi, functionName: 'allowance', args: [address, token, spender] })
        const now = Math.floor(Date.now() / 1000)
        if (amount < need || expiration < now + 600) {
          const ok = await write(`Allow Uniswap v4 to use ${symbol}`, {
            address: ADDR.permit2, abi: permit2Abi, functionName: 'approve', args: [token, spender, need, now + 3600],
          })
          if (!ok) return false
        }
      }
      return true
    },
    [address, write],
  )
}
