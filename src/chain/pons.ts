import { encodeAbiParameters, keccak256, parseAbi, type Address, type Hex, type PublicClient } from 'viem'
import { v4PositionsAbi, v4StateViewAbi } from './abis.ts'
import { ADDR, ZERO, isNative, same } from './addresses.ts'
import { COINS } from '../data/coins.ts'
import { amountsFor, priceFromSqrt, sqrtAtTick, usableMin } from './math.ts'

// The coins OFFORBIT put out on ponsfamily.com. Pons opens a Uniswap v4 pool holding the whole supply
// and hands the position to its locker. Addresses: https://pons-labs-llc.mintlify.site/v3/contracts
export const PONS_FACTORY: Address = '0x134216dE473810945cD63d6c874e7a5c42E64ced'
/** The wallet that sent some launches itself, and the Pons account that sent the others through Pons's launch API. */
const SENDER: Address = '0xF7949AE881Ebba4760C733B39F944E228dab3f94'
const ACCOUNT: Address = '0x17eC64d67473eAf8D250E82499312B7EEc9Bfa3B'
/** Only coins from our own list count, so nothing else those wallets launch is mistaken for one of these. */
const ours = (name: string, symbol: string) => COINS.some((c) => c.name === name && c.symbol === symbol)
export const ponsPage = (token: Address) => `https://ponsfamily.com/launchpad/${token}`

const factoryAbi = parseAbi([
  'struct LaunchedToken { address token; address curve; address deployer; address creatorFeeRecipient; address pairToken; uint256 graduationThreshold; uint24 poolFee; int24 tickSpacing; uint16 creatorTaxBps; bool buybackEnabled; uint8 phase; uint256 sweptQuote; uint256 sweptTokens; uint256 sweptAt; bool exists; }',
  'function getLaunchedToken(address token) view returns (LaunchedToken)',
  'function hookOf(address token) view returns (address)',
  'function locker() view returns (address)',
])
const coinAbi = parseAbi([
  'function name() view returns (string)', 'function symbol() view returns (string)', 'function logo() view returns (string)',
  'function description() view returns (string)', 'function totalSupply() view returns (uint256)',
])

/** One row of /api/launches: which coin, which position backs it, and the tick its pool opened at. */
export type PonsRow = { token: Address; position: string; tick: number; block: number }
export type PonsCoin = {
  token: Address; name: string; symbol: string; logo: string; note: string; time: bigint; pool: Hex
  /** Price of one coin and value of the whole supply, in ETH. */
  price: number; cap: number
  /** ETH that buyers have left in the locked position. */
  holds: bigint
  locked: boolean
}

export function ponsPoolId(token: Address, pair: Address, fee: number, spacing: number, hooks: Address): Hex {
  const [a, b] = BigInt(token) < BigInt(pair) ? [token, pair] : [pair, token]
  return keccak256(encodeAbiParameters(
    [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }], [a, b, fee, spacing, hooks],
  ))
}

type Fixed = Pick<PonsCoin, 'token' | 'name' | 'symbol' | 'logo' | 'note' | 'time' | 'pool' | 'locked'> & { supply: bigint; spacing: number; tick: number }
const fixed = new Map<string, Promise<Fixed | null>>()

/** What never changes about a coin. Null when the factory does not tie it to our wallets, it is not on our list, or it is not paired with ETH. */
function loadFixed(client: PublicClient, row: PonsRow): Promise<Fixed | null> {
  const key = row.token.toLowerCase()
  const hit = fixed.get(key)
  if (hit) return hit
  const coin = { address: row.token, abi: coinAbi } as const
  const factory = { address: PONS_FACTORY, abi: factoryAbi } as const
  const job = Promise.all([
    client.readContract({ ...factory, functionName: 'getLaunchedToken', args: [row.token] }),
    client.readContract({ ...factory, functionName: 'hookOf', args: [row.token] }),
    client.readContract({ ...factory, functionName: 'locker' }),
    client.readContract({ address: ADDR.v4Positions, abi: v4PositionsAbi, functionName: 'ownerOf', args: [BigInt(row.position)] }),
    client.readContract({ ...coin, functionName: 'name' }), client.readContract({ ...coin, functionName: 'symbol' }),
    client.readContract({ ...coin, functionName: 'logo' }), client.readContract({ ...coin, functionName: 'description' }),
    client.readContract({ ...coin, functionName: 'totalSupply' }),
  ]).then(([l, hook, locker, owner, name, symbol, logo, note, supply]) =>
    !l.exists || !(same(l.deployer, SENDER) || same(l.creatorFeeRecipient, ACCOUNT)) || !ours(name, symbol) || !isNative(l.pairToken) ? null
    : { token: row.token, name, symbol, logo, note, time: l.sweptAt, pool: ponsPoolId(row.token, ZERO, l.poolFee, l.tickSpacing, hook), locked: same(owner, locker), supply, spacing: l.tickSpacing, tick: row.tick })
  fixed.set(key, job)
  job.catch(() => fixed.delete(key))
  return job
}

/**
 * ETH sorts first, so the coin is currency1 and the pool's price counts coins per ETH. The position runs
 * from the opening tick down to the far end, and holds ETH only once somebody has bought.
 */
export function valueOf(sqrtP: bigint, liquidity: bigint, tick: number, spacing: number, supply: bigint) {
  const price = 1 / priceFromSqrt(sqrtP, 18, 18)
  const [holds] = amountsFor(sqrtP, sqrtAtTick(usableMin(spacing)), sqrtAtTick(tick), liquidity)
  return { price, cap: (price * Number(supply)) / 1e18, holds }
}

export async function loadPonsCoins(client: PublicClient, rows: PonsRow[]): Promise<PonsCoin[]> {
  const known = (await Promise.all(rows.map((r) => loadFixed(client, r)))).filter((x) => x !== null)
  const view = { address: ADDR.v4StateView, abi: v4StateViewAbi } as const
  return Promise.all(known.map(async ({ supply, spacing, tick, ...c }) => {
    const [[sqrtP], liquidity] = await Promise.all([
      client.readContract({ ...view, functionName: 'getSlot0', args: [c.pool] }), client.readContract({ ...view, functionName: 'getLiquidity', args: [c.pool] }),
    ])
    return { ...c, ...valueOf(sqrtP, liquidity, tick, spacing, supply) }
  }))
}
