import { isHash, sha256, stringToBytes, type Hash } from 'viem'
import { fromHeader } from './x402.ts'

// What OffRouter says about a paid call, from its response headers. None of it is proof by itself:
// the interface shows it as OffRouter's word, plus a link to the receipt the enclave signed.

const HOME = 'https://offrouter.org'

export type Proof = {
  /** Dollars, as OffRouter wrote them. */
  charge: string | null
  receipt: string | null
  /** exact: the enclave got our bytes as we sent them. rewritten: OffRouter changed the fields in `changes`. */
  forwarded: 'exact' | 'rewritten' | null
  changes: string | null
  payment: Hash | null
  /** SHA-256 of the request as it left this page. */
  sent: Hash
}

export function readProof(headers: Headers, body: string): Proof {
  const charge = headers.get('x-offrouter-charge-usd')
  const forwarded = headers.get('x-offrouter-forwarded')
  return {
    charge: charge && /^\d{1,6}(\.\d{1,18})?$/.test(charge) ? charge : null,
    receipt: atHome(headers.get('x-offrouter-receipt-url')),
    forwarded: forwarded === 'exact' || forwarded === 'rewritten' ? forwarded : null,
    changes: headers.get('x-offrouter-forwarded-changes')?.slice(0, 120) || null,
    payment: settled(headers.get('payment-response')),
    sent: sha256(stringToBytes(body)),
  }
}

/** Only a link that stays on OffRouter's own site is worth showing or following. */
function atHome(link: string | null): string | null {
  if (!link) return null
  try {
    const url = new URL(link, HOME)
    return url.origin === HOME ? url.href : null
  } catch {
    return null
  }
}

function settled(header: string | null): Hash | null {
  try {
    const { success, transaction } = fromHeader(header!) as { success?: unknown; transaction?: unknown }
    return success === true && typeof transaction === 'string' && isHash(transaction) ? transaction : null
  } catch {
    return null
  }
}

/**
 * Does the receipt name the request this page sent? The format is "aci/1", from the open-source gateway
 * that runs in the enclave: https://github.com/Dstack-TEE/private-ai-gateway, "Audit the receipt".
 * This compares hashes only. It does not check the receipt's signature, and must not be described as if it did.
 */
export async function matchReceipt(get: typeof fetch, proof: Proof): Promise<'same' | 'different' | 'unknown'> {
  if (!proof.receipt || proof.forwarded !== 'exact') return 'unknown'
  const res = await get(proof.receipt, { redirect: 'error', signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`The receipt answered ${res.status}`)
  const json = await res.json()
  const doc = json?.receipt ?? json
  const log: unknown[] = doc?.api_version === 'aci/1' && Array.isArray(doc.event_log) ? doc.event_log : []
  const hash = (log.find((e) => (e as { type?: unknown } | null)?.type === 'request.received') as { body_hash?: unknown } | undefined)?.body_hash
  if (typeof hash !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(hash)) return 'unknown'
  return hash === `sha256:${proof.sent.slice(2)}` ? 'same' : 'different'
}
