import {
  bytesToHex, getAddress, hashDomain, isAddress, keccak256, parseAbi, parseSignature, recoverTypedDataAddress, serializeSignature, stringToBytes,
  type Address, type Hex, type PublicClient,
} from 'viem'
import { ADDR, CHAIN_ID, ZERO, same } from './addresses.ts'

// Pay for one web request with one signature: x402 v2, scheme "exact", EIP-3009.
// https://github.com/coinbase/x402/tree/main/specs
// The wallet signs a USDG transfer that can be used once and runs out by itself. Everything below
// exists so that one request can never lead to two of them.

/** The most one request may cost: $0.01 in USDG, which has 6 decimals. */
export const PAY_CAP = 10_000n
const NETWORK = `eip155:${CHAIN_ID}`

export class PayError extends Error {
  /** True while the signed payment may still count. Then only that same payment may be sent again. */
  open: boolean
  constructor(message: string, open = false) {
    super(message)
    this.open = open
  }
}

export type Offer = {
  scheme: string; network: string; asset: Address; amount: string; payTo: Address; maxTimeoutSeconds: number
  extra: { name: string; version: string; assetTransferMethod?: string }
}
export type Authorization = { from: Address; to: Address; value: string; validAfter: string; validBefore: string; nonce: Hex }
type Required = { resource?: unknown; accepts: unknown[]; extensions?: unknown }

export const toHeader = (x: unknown) => btoa(Array.from(new TextEncoder().encode(JSON.stringify(x)), (b) => String.fromCharCode(b)).join(''))
export const fromHeader = (text: string): unknown => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0))))

const dollars = (units: bigint) => `$${(Number(units) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`

function sound(o: Offer): boolean {
  return typeof o.amount === 'string' && /^[1-9]\d{0,30}$/.test(o.amount) && isAddress(o.payTo, { strict: false }) && !same(o.payTo, ZERO)
    && Number.isInteger(o.maxTimeoutSeconds) && o.maxTimeoutSeconds > 0
    && typeof o.extra?.name === 'string' && typeof o.extra.version === 'string' && [undefined, 'eip3009'].includes(o.extra.assetTransferMethod)
}

/** The one offer this app takes: USDG on Robinhood Chain, for no more than the cap. */
export function chooseOffer(required: unknown): Offer {
  const r = required as { x402Version?: unknown; accepts?: unknown } | null
  if (r?.x402Version !== 2 || !Array.isArray(r.accepts)) throw new PayError('OffRouter sent a price this page cannot read. Nothing was paid.')
  const ours = (r.accepts as (Offer | null)[]).filter((o): o is Offer => o?.scheme === 'exact' && o.network === NETWORK && typeof o.asset === 'string' && same(o.asset, ADDR.usdg))
  if (!ours.length) throw new PayError('OffRouter did not offer to take USDG on Robinhood Chain. Nothing was paid.')
  const good = ours.filter(sound)
  if (!good.length) throw new PayError('OffRouter sent a price this page cannot read. Nothing was paid.')
  const cheapest = good.reduce((a, b) => (BigInt(b.amount) < BigInt(a.amount) ? b : a))
  if (BigInt(cheapest.amount) > PAY_CAP) throw new PayError(`OffRouter asks ${dollars(BigInt(cheapest.amount))} for this, over the ${dollars(PAY_CAP)} limit here. Nothing was paid.`)
  return cheapest
}

const TRANSFER = [
  { name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'value', type: 'uint256' },
  { name: 'validAfter', type: 'uint256' }, { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' },
] as const
const TRANSFER_TYPE = `TransferWithAuthorization(${TRANSFER.map((f) => `${f.type} ${f.name}`).join(',')})`

/** What the wallet is asked to sign. */
export const transferData = (offer: Offer, a: Authorization) => ({
  domain: { name: offer.extra.name, version: offer.extra.version, chainId: Number(offer.network.split(':')[1]), verifyingContract: getAddress(offer.asset) },
  types: { TransferWithAuthorization: TRANSFER },
  primaryType: 'TransferWithAuthorization' as const,
  message: { from: a.from, to: a.to, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce },
})
export type TransferData = ReturnType<typeof transferData>

/** The PAYMENT-SIGNATURE header. The offer, the resource and any extensions go back exactly as they came. */
export const paymentHeader = (required: Required, offer: Offer, authorization: Authorization, signature: Hex) =>
  toHeader({
    x402Version: 2, resource: required.resource, accepted: offer, payload: { signature, authorization },
    ...(required.extensions ? { extensions: required.extensions } : {}),
  })

const tokenAbi = parseAbi([
  'function DOMAIN_SEPARATOR() view returns (bytes32)',
  'function TRANSFER_WITH_AUTHORIZATION_TYPEHASH() view returns (bytes32)',
  'function authorizationState(address authorizer, bytes32 nonce) view returns (bool)',
  'function balanceOf(address) view returns (uint256)',
])
const clockAbi = parseAbi(['function getCurrentBlockTimestamp() view returns (uint256)'])
const chainTime = { address: ADDR.multicall3, abi: clockAbi, functionName: 'getCurrentBlockTimestamp' } as const

/** taken: the transfer happened. void: it did not and no longer can. open: it still may. */
export type Fate = 'taken' | 'void' | 'open'
export type Token = {
  /** Before anything is signed: is this the USDG contract we think it is, and is there enough? Answers with the chain's time. */
  check: (offer: Offer, from: Address, nonce: Hex) => Promise<number>
  fate: (a: Authorization) => Promise<Fate>
}

/** Both reads are one call each, so every value in them is from the same block. */
export const usdgOn = (client: PublicClient): Token => ({
  async check(offer, from, nonce) {
    const token = { address: getAddress(offer.asset), abi: tokenAbi } as const
    const [domain, type, used, balance, time] = await client.multicall({
      allowFailure: false,
      contracts: [
        { ...token, functionName: 'DOMAIN_SEPARATOR' }, { ...token, functionName: 'TRANSFER_WITH_AUTHORIZATION_TYPEHASH' },
        { ...token, functionName: 'authorizationState', args: [from, nonce] }, { ...token, functionName: 'balanceOf', args: [from] }, chainTime,
      ],
    }).catch(() => { throw new PayError('USDG could not be checked on the chain, so nothing was signed. Try again.') })
    const { name, version } = offer.extra
    const ours = hashDomain({
      domain: { name, version, chainId: BigInt(CHAIN_ID), verifyingContract: token.address },
      types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }] },
    })
    if (domain !== ours || type !== keccak256(stringToBytes(TRANSFER_TYPE)) || used) throw new PayError('What OffRouter asks you to sign does not match the USDG contract. Nothing was signed.')
    if (balance < BigInt(offer.amount)) throw new PayError(`This wallet does not hold the ${dollars(BigInt(offer.amount))} in USDG on Robinhood Chain that this needs. Nothing was paid.`)
    return Number(time)
  },
  async fate(a) {
    const [used, time] = await client.multicall({
      allowFailure: false, contracts: [{ address: ADDR.usdg, abi: tokenAbi, functionName: 'authorizationState', args: [a.from, a.nonce] }, chainTime],
    })
    return used ? 'taken' : time >= BigInt(a.validBefore) ? 'void' : 'open'
  },
})

export type Step = 'price' | 'sign' | 'answer' | 'confirm'
type Payer = {
  fetch: typeof fetch
  from: Address
  sign: (data: TransferData) => Promise<Hex>
  token: Token
  say?: (step: Step) => void
  now?: () => number
  wait?: (ms: number) => Promise<unknown>
}
type Ticket = { header: string; authorization: Authorization; amount: bigint }

/** Settling needs a few seconds, so a signature that arrives later than this is not worth sending. */
const MARGIN = 6
const LONGEST = 300
const PATIENCE = 120_000

/**
 * A fetch that settles a 402, good for one request. It asks for a signature at most once in its whole
 * life. Call it again with the same request and it sends the same payment again, which the USDG
 * contract accepts only once. To ask something else, make a new one.
 */
export function payOnce({ fetch, from, sign, token, say = () => {}, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }: Payer): typeof globalThis.fetch {
  let asked: string | null = null
  let ticket: Ticket | null = null

  async function buy(res: Response): Promise<Ticket> {
    let required: unknown = null
    try {
      const header = res.headers.get('payment-required')
      required = header ? fromHeader(header) : await res.json()
    } catch { /* refused just below */ }
    const offer = chooseOffer(required)
    const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(32)))
    const time = await token.check(offer, from, nonce)
    // The device clock, unless the chain shows that it is wrong.
    const start = Math.min(Math.max(Math.floor(now() / 1000), time), time + 60)
    const life = Math.min(offer.maxTimeoutSeconds, LONGEST)
    const authorization: Authorization = { from, to: getAddress(offer.payTo), value: offer.amount, validAfter: '0', validBefore: String(start + life), nonce }
    const data = transferData(offer, authorization)
    say('sign')
    const began = now()
    const raw = await sign(data)
    if ((now() - began) / 1000 > life - MARGIN) throw new PayError('The signature came too late for this price. Nothing was paid. Try again.')
    const signature = await plainSignature(raw, data, from)
    if (!signature) throw new PayError('OffRouter only takes signatures from plain wallets, and this one signs like a smart account. Nothing was paid.')
    return { header: paymentHeader(required as Required, offer, authorization, signature), authorization, amount: BigInt(offer.amount) }
  }

  /** What to tell someone once a signed payment has left the page. The chain decides, not the server. */
  async function verdict(t: Ticket, lead: string, final: boolean): Promise<PayError> {
    const fate = await token.fate(t.authorization).catch(() => 'open' as const)
    if (fate === 'void') return new PayError(`${lead} The payment was not taken and has run out, so nothing was paid.`)
    if (fate === 'taken' && final) return new PayError(`${lead} Your ${dollars(t.amount)} was taken. OffRouter says it refunds failed calls, and the unused part of others.`)
    return new PayError(`${lead} ${fate === 'taken' ? `Your ${dollars(t.amount)} was taken.` : 'The payment may still go through.'} Checking again sends the same payment, never a second one.`, true)
  }

  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const request = JSON.stringify([String(input), init.method ?? 'GET', init.body ?? null])
    if (asked !== null && (asked !== request || !ticket)) throw new PayError('This payment is for another request. Start a new one.')
    asked = request
    const send = (seconds: number, payment?: string) => {
      const headers = new Headers(init.headers)
      if (payment) headers.set('PAYMENT-SIGNATURE', payment)
      return fetch(input, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(seconds * 1000) })
    }

    if (!ticket) {
      say('price')
      const first = await send(20).catch(() => { throw new PayError('OffRouter could not be reached. Nothing was paid.') })
      if (first.ok) return first
      if (first.status !== 402) throw new PayError(`OffRouter answered ${first.status}. Nothing was paid.`)
      ticket = await buy(first)
    }

    const until = now() + PATIENCE
    say('answer')
    for (let lost = 0; ; ) {
      let res: Response, text: string
      try {
        res = await send(75, ticket.header)
        text = await res.text()
      } catch {
        // The payment may or may not have arrived. Sending it again cannot pay twice.
        if (++lost > 2) throw await verdict(ticket, 'The connection to OffRouter was lost.', false)
        await wait(2000 * lost)
        continue
      }
      if (res.ok) return new Response(text, { status: res.status, headers: res.headers })
      const { code, error } = problem(text)
      if (res.status === 402 && code === 'settlement_pending') {
        if (now() > until) throw await verdict(ticket, 'The payment has not confirmed yet.', false)
        say('confirm')
        await wait(pause(res.headers.get('retry-after')))
        continue
      }
      // Without a code this is not OffRouter speaking but something in front of it, which knows nothing about the payment.
      throw await verdict(ticket, words(res.status, code, error), code !== '')
    }
  }) as typeof globalThis.fetch
}

/** The 65-byte signature the token can check, or null when it is not `from` who signed. */
async function plainSignature(raw: Hex, data: TransferData, from: Address): Promise<Hex | null> {
  try {
    if (raw.length !== 132) return null
    const { r, s, yParity } = parseSignature(raw)
    // Some wallets end with 0 or 1 where the token expects 27 or 28.
    const signature = serializeSignature({ r, s, yParity })
    return same(await recoverTypedDataAddress({ ...data, signature }), from) ? signature : null
  } catch {
    return null
  }
}

/** Browsers cannot read Retry-After from OffRouter today, because it is not in its list of exposed headers. */
const pause = (header: string | null) => Math.min(Math.max(Number(header) || 3, 1), 20) * 1000

function problem(text: string): { code: string; error: string } {
  try {
    const b = JSON.parse(text)
    const at = typeof b?.error === 'object' && b.error ? b.error : b
    return { code: String(at?.code ?? ''), error: String((at === b ? b?.error : at?.message) ?? '') }
  } catch {
    return { code: '', error: '' }
  }
}

function words(status: number, code: string, error: string): string {
  if (code === 'payment_replayed') return 'OffRouter says this payment was already used, and its answer did not reach this page.'
  if (status === 402) return `OffRouter did not accept the payment${error ? `: ${error.replace(/\s+/g, ' ').slice(0, 140).replace(/\.$/, '')}` : ''}.`
  if (status === 429) return 'The model is busy right now.'
  return `OffRouter answered ${status}.`
}
