import { encodeAbiParameters, encodeFunctionData, encodePacked, type Address, type Hex } from 'viem'
import { v3PositionsAbi, v4PositionsAbi } from './abis.ts'
import { ZERO, isEth, isNative } from './addresses.ts'
import { amountsFor, ceilTo, floorTo, liquidityFor, shiftSqrt, sqrtAtTick, usableMax, usableMin } from './math.ts'

export type Shape = 'flat' | 'core' | 'rim'

export const SHAPES: { id: Shape; label: string; line: string }[] = [
  { id: 'flat', label: 'Flat', line: 'The same weight in every step.' },
  { id: 'core', label: 'Core', line: 'Heaviest at the current price. Earns most while price stays put.' },
  { id: 'rim', label: 'Rim', line: 'Heaviest at the far edges. Buys dips and sells rallies in steps.' },
]

export const MAX_STEPS = 40

/**
 * Default price tolerance, in basis points. v4 has to reserve tokens for the worst drift it allows,
 * so a loose tolerance there leaves part of the deposit unused. Blocks land about every 0.1s.
 */
export const DEFAULT_SLIPPAGE = { 3: 100, 4: 25 } as const

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address }

export type PoolState = {
  id: Hex
  venue: 3 | 4
  key: PoolKey
  sqrtPriceX96: bigint
  tick: number
}

export type Step = {
  lower: number
  upper: number
  side: 'above' | 'below' | 'at'
  weight: number
  liquidity: bigint
  amount0: bigint
  amount1: bigint
}

export type Ladder = { steps: Step[]; dropped: number; total0: bigint; total1: bigint }

/** Weight by distance from the current price: 0 at the price, 1 at the furthest step. */
export function weightAt(shape: Shape, distance: number): number {
  const d = Math.min(1, Math.max(0, distance))
  if (shape === 'core') return 1 + 9 * (1 - d) ** 2
  if (shape === 'rim') return 1 + 9 * d ** 2
  return 1
}

/** Snap a tick range outwards onto the pool's grid, so it always contains what was asked for. */
export function snapRange(lower: number, upper: number, spacing: number): [number, number] {
  let lo = Math.max(floorTo(Math.min(lower, upper), spacing), usableMin(spacing))
  let hi = Math.min(ceilTo(Math.max(lower, upper), spacing), usableMax(spacing))
  if (hi <= lo) {
    hi = Math.min(lo + spacing, usableMax(spacing))
    lo = hi - spacing
  }
  return [lo, hi]
}

export function cutSteps(lower: number, upper: number, spacing: number, count: number): [number, number][] {
  const slots = (upper - lower) / spacing
  const n = Math.max(1, Math.min(count, MAX_STEPS, slots))
  const edges = Array.from({ length: n + 1 }, (_, i) => lower + Math.round((i * slots) / n) * spacing)
  return edges.slice(0, -1).map((e, i) => [e, edges[i + 1]])
}

/** Split `total` by weight with integer arithmetic. The last weighted part takes the remainder. */
export function splitByWeight(total: bigint, weights: number[]): bigint[] {
  const scaled = weights.map((w) => BigInt(Math.round(w * 1e14)))
  const sum = scaled.reduce((a, b) => a + b, 0n)
  if (sum === 0n || total <= 0n) return weights.map(() => 0n)
  const parts = scaled.map((w) => (total * w) / sum)
  const last = scaled.findLastIndex((w) => w > 0n)
  parts[last] += total - parts.reduce((a, b) => a + b, 0n)
  return parts
}

/**
 * How much of a step's value has to be token0, from 0 to 1. Taken from the exact price rather than
 * the tick: with the tick, a step whose edge is the current tick would be given one token only.
 */
export function token0Share(sqrtP: bigint, lower: number, upper: number): number {
  const a = sqrtAtTick(lower)
  const b = sqrtAtTick(upper)
  if (sqrtP <= a) return 1
  if (sqrtP >= b) return 0
  const [n0, n1] = amountsFor(sqrtP, a, b, 10n ** 36n)
  const v0 = Number((((n0 * sqrtP) >> 96n) * sqrtP) >> 96n)
  return v0 / (v0 + Number(n1))
}

/** The other side's amount that spreads evenly with `amount`, given a range and shape. */
export function matchAmount(
  pool: PoolState, lower: number, upper: number, count: number, shape: Shape, amount: bigint, given: 0 | 1,
): bigint {
  const cuts = cutSteps(lower, upper, pool.key.tickSpacing, count)
  const mids = cuts.map(([a, b]) => Math.abs((a + b) / 2 - pool.tick))
  const far = Math.max(...mids, 1)
  let up = 0
  let down = 0
  cuts.forEach(([a, b], i) => {
    const w = weightAt(shape, mids[i] / far)
    const share = token0Share(pool.sqrtPriceX96, a, b)
    up += w * share
    down += w * (1 - share)
  })
  if (up === 0 || down === 0) return 0n
  const ratio = BigInt(Math.round((given === 0 ? down / up : up / down) * 1e9))
  const p = pool.sqrtPriceX96
  const other = given === 0 ? (((amount * p) >> 96n) * p) >> 96n : (((amount << 96n) / p) << 96n) / p
  return (other * ratio) / 1_000_000_000n
}

export function buildLadder(input: {
  pool: PoolState
  lower: number
  upper: number
  count: number
  shape: Shape
  amount0: bigint
  amount1: bigint
}): Ladder {
  const { pool, shape, amount0, amount1 } = input
  const cuts = cutSteps(input.lower, input.upper, pool.key.tickSpacing, input.count)
  const mids = cuts.map(([a, b]) => Math.abs((a + b) / 2 - pool.tick))
  const far = Math.max(...mids, 1)
  const sqrtP = pool.sqrtPriceX96

  const plan = cuts.map(([lower, upper], i) => {
    const sqrtA = sqrtAtTick(lower)
    const sqrtB = sqrtAtTick(upper)
    const side: Step['side'] = sqrtP <= sqrtA ? 'above' : sqrtP >= sqrtB ? 'below' : 'at'
    const up = token0Share(sqrtP, lower, upper)
    return { lower, upper, sqrtA, sqrtB, side, up, weight: weightAt(shape, mids[i] / far) }
  })
  // The step holding the current price can only use both tokens in one fixed ratio. Fund it first,
  // then hand whatever it could not use to the steps on either side of it.
  const parts0 = splitByWeight(amount0, plan.map((s) => s.weight * s.up))
  const parts1 = splitByWeight(amount1, plan.map((s) => s.weight * (1 - s.up)))
  const mid = plan.findIndex((s) => s.side === 'at')
  if (mid >= 0) {
    const m = plan[mid]
    const l = liquidityFor(sqrtP, m.sqrtA, m.sqrtB, parts0[mid], parts1[mid])
    const [use0, use1] = l ? amountsFor(sqrtP, m.sqrtA, m.sqrtB, l, true) : [0n, 0n]
    const keep0 = parts0[mid]
    const keep1 = parts1[mid]
    splitByWeight(amount0 - use0, plan.map((s) => (s.side === 'above' ? s.weight : 0))).forEach((v, i) => (parts0[i] = v))
    splitByWeight(amount1 - use1, plan.map((s) => (s.side === 'below' ? s.weight : 0))).forEach((v, i) => (parts1[i] = v))
    parts0[mid] = keep0
    parts1[mid] = keep1
  }

  const steps: Step[] = []
  let dropped = 0
  plan.forEach((s, i) => {
    const liquidity = liquidityFor(sqrtP, s.sqrtA, s.sqrtB, parts0[i], parts1[i])
    const [used0, used1] = amountsFor(sqrtP, s.sqrtA, s.sqrtB, liquidity, true)
    if (liquidity === 0n || (used0 === 0n && used1 === 0n)) dropped++
    steps.push({
      lower: s.lower,
      upper: s.upper,
      side: s.side,
      weight: s.weight,
      liquidity,
      amount0: liquidity ? used0 : 0n,
      amount1: liquidity ? used1 : 0n,
    })
  })
  return {
    steps,
    dropped,
    total0: steps.reduce((a, s) => a + s.amount0, 0n),
    total1: steps.reduce((a, s) => a + s.amount1, 0n),
  }
}

export type TxRequest = { to: Address; data: Hex; value: bigint }

const live = (steps: Step[]) => steps.filter((s) => s.liquidity > 0n)

/**
 * v3: one multicall on Uniswap's position manager, one mint per step.
 * The minimums are the amounts each step would take if price had already moved by the tolerance, so
 * the whole ladder reverts if price moves further than that before it lands.
 */
export function encodeV3Ladder(
  pool: PoolState,
  ladder: Ladder,
  owner: Address,
  slippageBps: number,
  deadline: bigint,
  positions: Address,
): TxRequest {
  const hi = shiftSqrt(pool.sqrtPriceX96, slippageBps)
  const lo = shiftSqrt(pool.sqrtPriceX96, -slippageBps)
  const calls = live(ladder.steps).map((s) => {
    const a = sqrtAtTick(s.lower)
    const b = sqrtAtTick(s.upper)
    const min0 = amountsFor(hi, a, b, s.liquidity)[0]
    const min1 = amountsFor(lo, a, b, s.liquidity)[1]
    return encodeFunctionData({
      abi: v3PositionsAbi,
      functionName: 'mint',
      args: [
        {
          token0: pool.key.currency0,
          token1: pool.key.currency1,
          fee: pool.key.fee,
          tickLower: s.lower,
          tickUpper: s.upper,
          amount0Desired: s.amount0,
          amount1Desired: s.amount1,
          amount0Min: (min0 * 999n) / 1000n,
          amount1Min: (min1 * 999n) / 1000n,
          recipient: owner,
          deadline,
        },
      ],
    })
  })
  const value = isEth(pool.key.currency0) ? ladder.total0 : isEth(pool.key.currency1) ? ladder.total1 : 0n
  if (value > 0n) calls.push(encodeFunctionData({ abi: v3PositionsAbi, functionName: 'refundETH' }))
  return { to: positions, value, data: encodeFunctionData({ abi: v3PositionsAbi, functionName: 'multicall', args: [calls] }) }
}

// v4-periphery Actions.sol
const A = { DECREASE: 0x01, MINT: 0x02, BURN: 0x03, SETTLE_PAIR: 0x0d, TAKE_PAIR: 0x11, SWEEP: 0x14 }
const keyType = {
  type: 'tuple',
  components: [
    { name: 'currency0', type: 'address' },
    { name: 'currency1', type: 'address' },
    { name: 'fee', type: 'uint24' },
    { name: 'tickSpacing', type: 'int24' },
    { name: 'hooks', type: 'address' },
  ],
} as const

export const packActions = (ids: number[]) => encodePacked(ids.map(() => 'uint8' as const), ids)

function unlockData(actions: number[], params: Hex[], deadline: bigint) {
  const data = encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], [packActions(actions), params])
  return encodeFunctionData({ abi: v4PositionsAbi, functionName: 'modifyLiquidities', args: [data, deadline] })
}

const pair = (k: PoolKey) => encodeAbiParameters([{ type: 'address' }, { type: 'address' }], [k.currency0, k.currency1])

/** Per-step ceilings for v4: what the step would need if price moved by the tolerance. */
function v4Caps(pool: PoolState, steps: Step[], slippageBps: number) {
  const hi = shiftSqrt(pool.sqrtPriceX96, slippageBps)
  const lo = shiftSqrt(pool.sqrtPriceX96, -slippageBps)
  return steps.map((s) => {
    const a = sqrtAtTick(s.lower)
    const b = sqrtAtTick(s.upper)
    return [amountsFor(lo, a, b, s.liquidity, true)[0] + 1n, amountsFor(hi, a, b, s.liquidity, true)[1] + 1n] as const
  })
}

/**
 * v4 takes liquidity and hard maximums instead of amounts. If price drifts, a step can ask for a
 * little more than quoted, so liquidity is scaled down until even the worst allowed drift costs no
 * more than the amounts you typed.
 */
export function fitV4(pool: PoolState, ladder: Ladder, slippageBps: number, max0: bigint, max1: bigint): Ladder {
  const caps = v4Caps(pool, live(ladder.steps), slippageBps)
  const need0 = caps.reduce((a, c) => a + c[0], 0n)
  const need1 = caps.reduce((a, c) => a + c[1], 0n)
  let num = 1n
  let den = 1n
  if (max0 > 0n && need0 > max0) [num, den] = [max0, need0]
  if (max1 > 0n && need1 > max1 && max1 * den < num * need1) [num, den] = [max1, need1]
  if (num === den) return ladder
  const steps = ladder.steps.map((s) => {
    const liquidity = (((s.liquidity * num) / den) * 99_999n) / 100_000n
    const [amount0, amount1] = amountsFor(pool.sqrtPriceX96, sqrtAtTick(s.lower), sqrtAtTick(s.upper), liquidity, true)
    return { ...s, liquidity, amount0: liquidity ? amount0 : 0n, amount1: liquidity ? amount1 : 0n }
  })
  return {
    steps,
    dropped: steps.filter((s) => s.liquidity === 0n).length,
    total0: steps.reduce((a, s) => a + s.amount0, 0n),
    total1: steps.reduce((a, s) => a + s.amount1, 0n),
  }
}

export function v4LadderCaps(pool: PoolState, ladder: Ladder, slippageBps: number): [bigint, bigint] {
  const caps = v4Caps(pool, live(ladder.steps), slippageBps)
  return [caps.reduce((a, c) => a + c[0], 0n), caps.reduce((a, c) => a + c[1], 0n)]
}

export function encodeV4Ladder(
  pool: PoolState,
  ladder: Ladder,
  owner: Address,
  slippageBps: number,
  deadline: bigint,
  positions: Address,
): TxRequest {
  const steps = live(ladder.steps)
  const caps = v4Caps(pool, steps, slippageBps)
  const actions = steps.map(() => A.MINT)
  const params = steps.map((s, i) =>
    encodeAbiParameters(
      [keyType, { type: 'int24' }, { type: 'int24' }, { type: 'uint256' }, { type: 'uint128' }, { type: 'uint128' }, { type: 'address' }, { type: 'bytes' }],
      [pool.key, s.lower, s.upper, s.liquidity, caps[i][0], caps[i][1], owner, '0x'],
    ),
  )
  actions.push(A.SETTLE_PAIR)
  params.push(pair(pool.key))
  let value = 0n
  if (isNative(pool.key.currency0)) {
    value = caps.reduce((a, c) => a + c[0], 0n)
    actions.push(A.SWEEP)
    params.push(encodeAbiParameters([{ type: 'address' }, { type: 'address' }], [ZERO, owner]))
  }
  return { to: positions, value, data: unlockData(actions, params, deadline) }
}

// ------------------------------------------------------------------ exits

export type Exit = { tokenId: bigint; lower: number; upper: number; liquidity: bigint }

const floors = (pool: PoolState, p: Exit, slippageBps: number): [bigint, bigint] => {
  const a = sqrtAtTick(p.lower)
  const b = sqrtAtTick(p.upper)
  return [
    amountsFor(shiftSqrt(pool.sqrtPriceX96, slippageBps), a, b, p.liquidity)[0],
    amountsFor(shiftSqrt(pool.sqrtPriceX96, -slippageBps), a, b, p.liquidity)[1],
  ]
}

const U128 = (1n << 128n) - 1n

/** Close (or only collect from) any number of v3 positions in one pool, in one transaction. */
export function encodeV3Exit(
  pool: PoolState,
  list: Exit[],
  owner: Address,
  mode: 'close' | 'collect',
  slippageBps: number,
  deadline: bigint,
  positions: Address,
): TxRequest {
  const { currency0, currency1 } = pool.key
  const hasEth = isEth(currency0) || isEth(currency1)
  const calls: Hex[] = []
  const add = (functionName: string, args: unknown[]) =>
    calls.push(encodeFunctionData({ abi: v3PositionsAbi, functionName, args } as never))
  for (const p of list) {
    if (mode === 'close' && p.liquidity > 0n) {
      const [amount0Min, amount1Min] = floors(pool, p, slippageBps)
      add('decreaseLiquidity', [{ tokenId: p.tokenId, liquidity: p.liquidity, amount0Min, amount1Min, deadline }])
    }
    // With WETH in the pair, collect into the manager first so it can be unwrapped to ETH.
    add('collect', [{ tokenId: p.tokenId, recipient: hasEth ? ZERO : owner, amount0Max: U128, amount1Max: U128 }])
    if (mode === 'close') add('burn', [p.tokenId])
  }
  if (hasEth) {
    add('unwrapWETH9', [0n, owner])
    add('sweepToken', [isEth(currency0) ? currency1 : currency0, 0n, owner])
  }
  return { to: positions, value: 0n, data: encodeFunctionData({ abi: v3PositionsAbi, functionName: 'multicall', args: [calls] }) }
}

export function encodeV4Exit(
  pool: PoolState,
  list: Exit[],
  owner: Address,
  mode: 'close' | 'collect',
  slippageBps: number,
  deadline: bigint,
  positions: Address,
): TxRequest {
  const actions: number[] = []
  const params: Hex[] = []
  for (const p of list) {
    if (mode === 'close') {
      const [min0, min1] = floors(pool, p, slippageBps)
      actions.push(A.BURN)
      params.push(
        encodeAbiParameters([{ type: 'uint256' }, { type: 'uint128' }, { type: 'uint128' }, { type: 'bytes' }], [p.tokenId, min0, min1, '0x']),
      )
    } else {
      actions.push(A.DECREASE)
      params.push(
        encodeAbiParameters(
          [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint128' }, { type: 'uint128' }, { type: 'bytes' }],
          [p.tokenId, 0n, 0n, 0n, '0x'],
        ),
      )
    }
  }
  actions.push(A.TAKE_PAIR)
  params.push(
    encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'address' }], [pool.key.currency0, pool.key.currency1, owner]),
  )
  return { to: positions, value: 0n, data: unlockData(actions, params, deadline) }
}
