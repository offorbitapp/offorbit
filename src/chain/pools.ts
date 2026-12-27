import { hexToString, type Address, type Hex, type PublicClient } from 'viem'
import { erc20Abi, v3FactoryAbi, v3PoolAbi, v3TickLensAbi, v4PositionsAbi, v4StateViewAbi } from './abis.ts'
import { ADDR, BEACON_SLOT, EQUITY_BEACON, ZERO, isCash, isEth, isNative, same } from './addresses.ts'
import type { PoolState } from './ladder.ts'
import { amountsFor, priceFromSqrt, sqrtAtTick } from './math.ts'

export type Token = { address: Address; symbol: string; name: string; decimals: number; equity: boolean }

export type Pool = PoolState & {
  liquidity: bigint
  token0: Token
  token1: Token
  /** True when the token people think of as "the coin" is token1, so prices read the right way up. */
  flipped: boolean
}

export const isPoolId = (id: string): id is Hex => /^0x([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(id)

const clean = (s: string, max: number) => {
  const t = s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, '').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

const tokenCache = new Map<string, Promise<Token>>()

export function loadToken(client: PublicClient, address: Address): Promise<Token> {
  if (isEth(address)) return Promise.resolve({ address, symbol: 'ETH', name: 'Ether', decimals: 18, equity: false })
  const key = address.toLowerCase()
  const hit = tokenCache.get(key)
  if (hit) return hit
  const read = async (functionName: 'symbol' | 'name') => {
    try {
      return await client.readContract({ address, abi: erc20Abi, functionName })
    } catch {
      return hexToString('0x3f')
    }
  }
  const job = (async () => {
    const [symbol, name, decimals, slot] = await Promise.all([
      read('symbol'),
      read('name'),
      client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
      client.getStorageAt({ address, slot: BEACON_SLOT }).catch(() => undefined),
    ])
    const equity = !!slot && slot.toLowerCase().endsWith(EQUITY_BEACON.slice(2))
    return { address, symbol: clean(symbol, 14), name: clean(name.replace(/\s*•\s*Robinhood Token\s*$/i, ''), 48), decimals, equity }
  })()
  tokenCache.set(key, job)
  job.catch(() => tokenCache.delete(key))
  return job
}

/** The quote side is USDG if there is one, else ETH. With neither, token1. */
export function isFlipped(token0: Address, token1: Address): boolean {
  if (same(token0, ADDR.usdg)) return true
  if (same(token1, ADDR.usdg)) return false
  return isCash(token0) && !isCash(token1)
}

export class PoolError extends Error {}

export async function loadPool(client: PublicClient, id: Hex): Promise<Pool> {
  let state: PoolState
  let liquidity: bigint
  if (id.length === 42) {
    const c = { address: id as Address, abi: v3PoolAbi } as const
    const [token0, token1, fee, tickSpacing, slot0, liq] = await Promise.all([
      client.readContract({ ...c, functionName: 'token0' }),
      client.readContract({ ...c, functionName: 'token1' }),
      client.readContract({ ...c, functionName: 'fee' }),
      client.readContract({ ...c, functionName: 'tickSpacing' }),
      client.readContract({ ...c, functionName: 'slot0' }),
      client.readContract({ ...c, functionName: 'liquidity' }),
    ]).catch(() => {
      throw new PoolError('This address is not a Uniswap v3 pool on Robinhood Chain.')
    })
    // Anyone can deploy a contract with the same functions. Only the factory's own pool counts.
    const official = await client.readContract({
      address: ADDR.v3Factory, abi: v3FactoryAbi, functionName: 'getPool', args: [token0, token1, fee],
    })
    if (!same(official, id)) throw new PoolError('This pool was not created by the Uniswap v3 factory, so OFFORBIT will not trade against it.')
    state = {
      id, venue: 3, sqrtPriceX96: slot0[0], tick: slot0[1],
      key: { currency0: token0, currency1: token1, fee, tickSpacing, hooks: ZERO },
    }
    liquidity = liq
  } else {
    const [key, slot0, liq] = await Promise.all([
      client.readContract({ address: ADDR.v4Positions, abi: v4PositionsAbi, functionName: 'poolKeys', args: [id.slice(0, 52) as Hex] }),
      client.readContract({ address: ADDR.v4StateView, abi: v4StateViewAbi, functionName: 'getSlot0', args: [id] }),
      client.readContract({ address: ADDR.v4StateView, abi: v4StateViewAbi, functionName: 'getLiquidity', args: [id] }),
    ])
    if (key[3] === 0) throw new PoolError('Uniswap’s position manager has no record of this v4 pool, so nobody can open a position in it from here.')
    if (!isNative(key[4])) throw new PoolError('This v4 pool runs a custom hook contract that can change how trades and deposits behave. OFFORBIT only works with hookless pools.')
    state = {
      id, venue: 4, sqrtPriceX96: slot0[0], tick: slot0[1],
      key: { currency0: key[0], currency1: key[1], fee: key[2], tickSpacing: key[3], hooks: key[4] },
    }
    liquidity = liq
  }
  if (state.sqrtPriceX96 === 0n) throw new PoolError('This pool exists but has never been given a price.')
  const [token0, token1] = await Promise.all([loadToken(client, state.key.currency0), loadToken(client, state.key.currency1)])
  return { ...state, liquidity, token0, token1, flipped: isFlipped(state.key.currency0, state.key.currency1) }
}

export const baseOf = (p: Pool) => (p.flipped ? p.token1 : p.token0)
export const quoteOf = (p: Pool) => (p.flipped ? p.token0 : p.token1)

/** Price of the base token in the quote token. */
export function poolPrice(p: Pool): number {
  const raw = priceFromSqrt(p.sqrtPriceX96, p.token0.decimals, p.token1.decimals)
  return p.flipped ? 1 / raw : raw
}

export const feePct = (p: { key: { fee: number } }) => (p.key.fee & 0x800000 ? null : p.key.fee / 10_000)

export async function loadEthUsd(client: PublicClient): Promise<number> {
  const slot0 = await client.readContract({ address: ADDR.ethUsdPool, abi: v3PoolAbi, functionName: 'slot0' })
  return priceFromSqrt(slot0[0], 18, 6)
}

// ------------------------------------------------------------------- depth

export type DepthBar = { lower: number; upper: number; value: number }

/** Value resting in each tick band around the price, in quote-token units, from the pool's own ticks. */
export async function loadDepth(client: PublicClient, pool: Pool, span: number, bars: number): Promise<DepthBar[]> {
  const s = pool.key.tickSpacing
  const from = pool.tick - span
  const to = pool.tick + span
  const w0 = Math.floor(from / s) >> 8
  const w1 = Math.floor(to / s) >> 8
  const words = Array.from({ length: Math.min(w1 - w0 + 1, 48) }, (_, i) => w0 + i)
  const nets = new Map<number, bigint>()
  if (pool.venue === 3) {
    const res = await Promise.all(
      words.map((w) =>
        client.readContract({ address: ADDR.v3TickLens, abi: v3TickLensAbi, functionName: 'getPopulatedTicksInWord', args: [pool.id as Address, w] }),
      ),
    )
    for (const t of res.flat()) nets.set(t.tick, t.liquidityNet)
  } else {
    const maps = await Promise.all(
      words.map((w) => client.readContract({ address: ADDR.v4StateView, abi: v4StateViewAbi, functionName: 'getTickBitmap', args: [pool.id, w] })),
    )
    const ticks: number[] = []
    maps.forEach((bits, i) => {
      for (let b = 0; b < 256; b++) if ((bits >> BigInt(b)) & 1n) ticks.push(((words[i] << 8) + b) * s)
    })
    const near = ticks.filter((t) => t >= from - s && t <= to + s).slice(0, 600)
    const res = await Promise.all(
      near.map((t) => client.readContract({ address: ADDR.v4StateView, abi: v4StateViewAbi, functionName: 'getTickLiquidity', args: [pool.id, t] })),
    )
    near.forEach((t, i) => nets.set(t, res[i][1]))
  }

  const sorted = [...nets.keys()].sort((a, b) => a - b)
  const activeAt = (tick: number) => {
    let l = pool.liquidity
    if (tick >= pool.tick) for (const t of sorted) { if (t > pool.tick && t <= tick) l += nets.get(t)! }
    else for (const t of sorted) { if (t <= pool.tick && t > tick) l -= nets.get(t)! }
    return l < 0n ? 0n : l
  }
  const price = priceFromSqrt(pool.sqrtPriceX96, pool.token0.decimals, pool.token1.decimals)
  const width = (2 * span) / bars
  return Array.from({ length: bars }, (_, i) => {
    const lower = Math.round(from + i * width)
    const upper = Math.round(from + (i + 1) * width)
    const [a0, a1] = amountsFor(pool.sqrtPriceX96, sqrtAtTick(lower), sqrtAtTick(upper), activeAt(Math.floor((lower + upper) / 2)))
    const v0 = Number(a0) / 10 ** pool.token0.decimals
    const v1 = Number(a1) / 10 ** pool.token1.decimals
    return { lower, upper, value: pool.flipped ? v0 + v1 / price : v0 * price + v1 }
  })
}
