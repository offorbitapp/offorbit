// Uniswap tick and liquidity math on bigint, rounding the same way the contracts do.

export const Q96 = 1n << 96n
export const Q128 = 1n << 128n
const Q256 = 1n << 256n
export const MIN_TICK = -887272
export const MAX_TICK = 887272

const FACTORS: [number, bigint][] = [
  [0x2, 0xfff97272373d413259a46990580e213an],
  [0x4, 0xfff2e50f5f656932ef12357cf3c7fdccn],
  [0x8, 0xffe5caca7e10e4e61c3624eaa0941cd0n],
  [0x10, 0xffcb9843d60f6159c9db58835c926644n],
  [0x20, 0xff973b41fa98c081472e6896dfb254c0n],
  [0x40, 0xff2ea16466c96a3843ec78b326b52861n],
  [0x80, 0xfe5dee046a99a2a811c461f1969c3053n],
  [0x100, 0xfcbe86c7900a88aedcffc83b479aa3a4n],
  [0x200, 0xf987a7253ac413176f2b074cf7815e54n],
  [0x400, 0xf3392b0822b70005940c7a398e4b70f3n],
  [0x800, 0xe7159475a2c29b7443b29c7fa6e889d9n],
  [0x1000, 0xd097f3bdfd2022b8845ad8f792aa5825n],
  [0x2000, 0xa9f746462d870fdf8a65dc1f90e061e5n],
  [0x4000, 0x70d869a156d2a1b890bb3df62baf32f7n],
  [0x8000, 0x31be135f97d08fd981231505542fcfa6n],
  [0x10000, 0x9aa508b5b7a84e1c677de54f3e99bc9n],
  [0x20000, 0x5d6af8dedb81196699c329225ee604n],
  [0x40000, 0x2216e584f5fa1ea926041bedfe98n],
  [0x80000, 0x48a170391f7dc42444e8fa2n],
]

export function sqrtAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) throw new Error(`tick out of range: ${tick}`)
  const abs = Math.abs(tick)
  let ratio = abs & 1 ? 0xfffcb933bd6fad37aa2d162d1a594001n : Q128
  for (const [bit, factor] of FACTORS) if (abs & bit) ratio = (ratio * factor) >> 128n
  if (tick > 0) ratio = (Q256 - 1n) / ratio
  return (ratio >> 32n) + (ratio % (1n << 32n) === 0n ? 0n : 1n)
}

const LOG_BASE = Math.log(1.0001)

/** Human price of token0 in token1 at a tick. */
export const priceAtTick = (tick: number, dec0: number, dec1: number) => Math.exp(tick * LOG_BASE) * 10 ** (dec0 - dec1)

/** Fractional tick for a human price of token0 in token1. */
export const tickAtPrice = (price: number, dec0: number, dec1: number) =>
  Math.log(price / 10 ** (dec0 - dec1)) / LOG_BASE

/** Human price of token0 in token1 for a pool's square-root price. */
export function priceFromSqrt(sqrtP: bigint, dec0: number, dec1: number): number {
  const s = Number(sqrtP) / 2 ** 96
  return s * s * 10 ** (dec0 - dec1)
}

/** Multiply a square-root price by sqrt(1 + bps/10000). */
export function shiftSqrt(sqrtP: bigint, bps: number): bigint {
  const f = Math.sqrt(1 + bps / 10_000)
  const next = (sqrtP * BigInt(Math.round(f * 1e12))) / 1_000_000_000_000n
  const lo = sqrtAtTick(MIN_TICK)
  const hi = sqrtAtTick(MAX_TICK)
  return next < lo ? lo : next > hi ? hi : next
}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b

/** Token amounts behind `liquidity` between two square-root prices, at the current one. */
export function amountsFor(
  sqrtP: bigint,
  sqrtA: bigint,
  sqrtB: bigint,
  liquidity: bigint,
  roundUp = false,
): [bigint, bigint] {
  const p = sqrtP < sqrtA ? sqrtA : sqrtP > sqrtB ? sqrtB : sqrtP
  const div = roundUp ? ceilDiv : (a: bigint, b: bigint) => a / b
  const amount0 = p < sqrtB ? div(div((liquidity << 96n) * (sqrtB - p), sqrtB), p) : 0n
  const amount1 = p > sqrtA ? div(liquidity * (p - sqrtA), Q96) : 0n
  return [amount0, amount1]
}

/** The most liquidity two amounts can fund, the way the v3 periphery computes it. */
export function liquidityFor(sqrtP: bigint, sqrtA: bigint, sqrtB: bigint, a0: bigint, a1: bigint): bigint {
  const l0 = (lo: bigint) => (a0 * ((lo * sqrtB) / Q96)) / (sqrtB - lo)
  const l1 = (hi: bigint) => (a1 * Q96) / (hi - sqrtA)
  if (sqrtP <= sqrtA) return l0(sqrtA)
  if (sqrtP >= sqrtB) return l1(sqrtB)
  const x = l0(sqrtP)
  const y = l1(sqrtP)
  return x < y ? x : y
}

export const floorTo = (tick: number, spacing: number) => Math.floor(tick / spacing) * spacing
export const ceilTo = (tick: number, spacing: number) => Math.ceil(tick / spacing) * spacing
export const usableMin = (spacing: number) => Math.ceil(MIN_TICK / spacing) * spacing
export const usableMax = (spacing: number) => Math.floor(MAX_TICK / spacing) * spacing
export const wrap256 = (x: bigint) => ((x % Q256) + Q256) % Q256
