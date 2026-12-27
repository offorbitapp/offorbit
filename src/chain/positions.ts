import type { Address, Hex, PublicClient } from 'viem'
import { encodeAbiParameters, keccak256 } from 'viem'
import { v3FactoryAbi, v3PositionsAbi, v4PositionsAbi, v4StateViewAbi } from './abis.ts'
import { ADDR, isEth, same } from './addresses.ts'
import type { PoolKey } from './ladder.ts'
import { Q128, amountsFor, sqrtAtTick, wrap256 } from './math.ts'
import { loadPool, type Pool } from './pools.ts'

export type Position = {
  venue: 3 | 4
  tokenId: bigint
  owner: Address
  pool: Pool
  lower: number
  upper: number
  liquidity: bigint
  amount0: bigint
  amount1: bigint
  fees0: bigint
  fees1: bigint
}

const U128 = (1n << 128n) - 1n
const signed24 = (x: bigint) => Number(BigInt.asIntN(24, x))

export const poolIdOf = (k: PoolKey): Hex =>
  keccak256(
    encodeAbiParameters(
      [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
      [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks],
    ),
  )

type Raw = Omit<Position, 'pool' | 'amount0' | 'amount1' | 'fees0' | 'fees1'> & { poolId: Hex }

async function rawV3(client: PublicClient, tokenId: bigint): Promise<Raw | null> {
  const c = { address: ADDR.v3Positions, abi: v3PositionsAbi } as const
  try {
    const [p, owner] = await Promise.all([
      client.readContract({ ...c, functionName: 'positions', args: [tokenId] }),
      client.readContract({ ...c, functionName: 'ownerOf', args: [tokenId] }),
    ])
    const poolId = await client.readContract({
      address: ADDR.v3Factory, abi: v3FactoryAbi, functionName: 'getPool', args: [p[2], p[3], p[4]],
    })
    return { venue: 3, tokenId, owner, poolId, lower: p[5], upper: p[6], liquidity: p[7] }
  } catch {
    return null
  }
}

async function rawV4(client: PublicClient, tokenId: bigint): Promise<Raw | null> {
  const c = { address: ADDR.v4Positions, abi: v4PositionsAbi } as const
  try {
    const [[key, info], liquidity, owner] = await Promise.all([
      client.readContract({ ...c, functionName: 'getPoolAndPositionInfo', args: [tokenId] }),
      client.readContract({ ...c, functionName: 'getPositionLiquidity', args: [tokenId] }),
      client.readContract({ ...c, functionName: 'ownerOf', args: [tokenId] }),
    ])
    // PositionInfo packs, from the low bits: 8 of flags, tickLower (24), tickUpper (24), pool id (200).
    return { venue: 4, tokenId, owner, poolId: poolIdOf(key), lower: signed24(info >> 8n), upper: signed24(info >> 32n), liquidity }
  } catch {
    return null
  }
}

async function feesOf(client: PublicClient, r: Raw): Promise<[bigint, bigint]> {
  if (r.venue === 3) {
    // The position manager's own answer: run collect without sending it.
    const { result } = await client.simulateContract({
      account: r.owner, address: ADDR.v3Positions, abi: v3PositionsAbi, functionName: 'collect',
      args: [{ tokenId: r.tokenId, recipient: r.owner, amount0Max: U128, amount1Max: U128 }],
    })
    return [result[0], result[1]]
  }
  const c = { address: ADDR.v4StateView, abi: v4StateViewAbi } as const
  const salt = `0x${r.tokenId.toString(16).padStart(64, '0')}` as Hex
  const [now, then] = await Promise.all([
    client.readContract({ ...c, functionName: 'getFeeGrowthInside', args: [r.poolId, r.lower, r.upper] }),
    client.readContract({ ...c, functionName: 'getPositionInfo', args: [r.poolId, ADDR.v4Positions, r.lower, r.upper, salt] }),
  ])
  return [(wrap256(now[0] - then[1]) * r.liquidity) / Q128, (wrap256(now[1] - then[2]) * r.liquidity) / Q128]
}

export async function hydrate(
  client: PublicClient,
  ids: { venue: number; tokenId: bigint }[],
  opts: { fees?: boolean; owner?: Address } = {},
): Promise<Position[]> {
  const raws = (await Promise.all(ids.map((p) => (p.venue === 3 ? rawV3(client, p.tokenId) : rawV4(client, p.tokenId))))).filter(
    (r): r is Raw => !!r && (!opts.owner || same(r.owner, opts.owner)),
  )
  const pools = new Map<string, Pool | null>()
  await Promise.all(
    [...new Set(raws.map((r) => r.poolId))].map(async (id) => pools.set(id, await loadPool(client, id).catch(() => null))),
  )
  const out = await Promise.all(
    raws.map(async ({ poolId, ...r }) => {
      const pool = pools.get(poolId)
      if (!pool) return null
      const [amount0, amount1] = amountsFor(pool.sqrtPriceX96, sqrtAtTick(r.lower), sqrtAtTick(r.upper), r.liquidity)
      const [fees0, fees1] = opts.fees ? await feesOf(client, { ...r, poolId }).catch(() => [0n, 0n] as [bigint, bigint]) : [0n, 0n]
      return { ...r, pool, amount0, amount1, fees0, fees1 }
    }),
  )
  return out.filter((p): p is Position => !!p)
}

export async function v3TokenIds(client: PublicClient, owner: Address, limit = 200): Promise<bigint[]> {
  const c = { address: ADDR.v3Positions, abi: v3PositionsAbi } as const
  const n = Number(await client.readContract({ ...c, functionName: 'balanceOf', args: [owner] }))
  const start = Math.max(0, n - limit)
  return Promise.all(
    Array.from({ length: n - start }, (_, i) =>
      client.readContract({ ...c, functionName: 'tokenOfOwnerByIndex', args: [owner, BigInt(start + i)] }),
    ),
  )
}

/**
 * What a position holds in ETH and USDG only, in ETH. The other token is left out on purpose: its
 * price comes from the same pool, so counting it would let anyone rank up with a coin they made up.
 */
export function cashValueEth(p: Position, ethUsd: number): number {
  const side = (address: string, amount: bigint) =>
    isEth(address) ? Number(amount) / 1e18 : same(address, ADDR.usdg) ? Number(amount) / 1e6 / ethUsd : 0
  return side(p.pool.key.currency0, p.amount0) + side(p.pool.key.currency1, p.amount1)
}
