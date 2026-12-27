import { MAX_STEPS, SHAPES, snapRange, type PoolState, type Shape } from './ladder.ts'
import { readProof, type Proof } from './receipt.ts'

// A sentence in, a ladder plan out, through a sealed model on OffRouter. Only in builds with VITE_PLANNER=1.

/** All the model may decide. No wallet, no amount, no calldata. */
export type Plan = {
  lower: number // percent below the current price, as a negative number
  upper: number // percent above it
  steps: number
  shape: Shape
}

export const WIDEST = 90

const RULES = `You turn a market view into a liquidity range.
Reply with one JSON object and nothing else:
{"lower": -8, "upper": 12, "steps": 24, "shape": "core"}
lower: percent below the current price, -${WIDEST} to below 0.
upper: percent above it, above 0 to ${WIDEST}.
steps: whole number, 1 to ${MAX_STEPS}.
shape: "flat" spreads evenly, "core" is heaviest at the current price,
"rim" is heaviest at the far edges.`

/** The plan comes back inside the message. As a tool call its arguments would stay readable outside the encryption. */
export const planRequest = (view: string, pair: string, price: number) => ({
  model: 'gpt-oss-120b',
  max_tokens: 1024,
  temperature: 0,
  messages: [
    { role: 'system', content: RULES },
    { role: 'user', content: `${pair} trades at ${price}. ${view}` },
  ],
})

/** Model output is untrusted input: anything unexpected is refused, never repaired. */
export function readPlan(text: string): Plan | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  const { lower, upper, steps, shape } = raw as Record<string, unknown>
  if (typeof lower !== 'number' || typeof upper !== 'number') return null
  if (!(lower < 0 && lower >= -WIDEST && upper > 0 && upper <= WIDEST)) return null
  if (!Number.isInteger(steps) || (steps as number) < 1 || (steps as number) > MAX_STEPS) return null
  if (!SHAPES.some((s) => s.id === shape)) return null
  return { lower, upper, steps: steps as number, shape: shape as Shape }
}

const ticks = (percent: number) => Math.log(1 + percent / 100) / Math.log(1.0001)

/** From percent to the pool's own grid. `flipped`: the app shows the price of token1 in token0. */
export function planRange(plan: Plan, pool: PoolState, flipped: boolean): [number, number] {
  const [a, b] = [ticks(plan.lower), ticks(plan.upper)]
  return flipped
    ? snapRange(pool.tick - b, pool.tick - a, pool.key.tickSpacing)
    : snapRange(pool.tick + a, pool.tick + b, pool.key.tickSpacing)
}

/** `pay` is a fetch that settles OffRouter's 402 from the user's own wallet. */
export async function askPlan(pay: typeof fetch, view: string, pair: string, price: number): Promise<Plan | null> {
  const res = await pay('https://offrouter.org/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(planRequest(view, pair, price)),
  })
  if (!res.ok) throw new Error(`OffRouter answered ${res.status}`)
  const answer = await res.json()
  return readPlan(answer?.choices?.[0]?.message?.content ?? '')
}

export type Answer = { plan: Plan | null; proof: Proof }

/** The plan together with what the call cost. An answer that cannot be read was still paid for, so it keeps its receipt. */
export async function askPaidPlan(pay: typeof fetch, view: string, pair: string, price: number): Promise<Answer> {
  const kept: { proof?: Proof } = {}
  const watched = (async (url: string, init: RequestInit) => {
    const res = await pay(url, init)
    if (res.ok) kept.proof = readProof(res.headers, String(init.body))
    return res
  }) as typeof fetch
  try {
    return { plan: await askPlan(watched, view, pair, price), proof: kept.proof! }
  } catch (e) {
    if (kept.proof) return { plan: null, proof: kept.proof }
    throw e
  }
}
