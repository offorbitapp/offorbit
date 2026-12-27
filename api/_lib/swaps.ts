export const POOL_MANAGER = '0x8366a39cc670b4001a1121b8f6a443a643e40951'
const V3_SWAP = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67'
const V4_SWAP = '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f'

export type Log = { blockNumber: string; blockTimestamp?: string; transactionHash: string; logIndex: string; data: string }
export type Swap = { block: number; time: number; tx: string; log: number; d0: string; d1: string; sqrt: string }

/** The log filter for one pool: a v3 pool is its own contract, a v4 pool is a topic on the shared manager. */
export const swapFilter = (id: string) =>
  id.length === 42 ? { address: id, topics: [V3_SWAP] } : { address: POOL_MANAGER, topics: [V4_SWAP, id] }

const word = (data: string, i: number) => BigInt(`0x${data.slice(2 + i * 64, 2 + (i + 1) * 64) || '0'}`)

/** Uniswap v3 reports what the pool gained, v4 what the trader gained. Both come out as the pool's change. */
export function decodeSwap(id: string, l: Log, timeAt: (block: number) => number): Swap {
  const sign = id.length === 42 ? 1n : -1n
  const block = Number(l.blockNumber)
  const stamped = Number(l.blockTimestamp ?? 0)
  return {
    block, time: stamped > 0 ? stamped : timeAt(block), tx: l.transactionHash, log: Number(l.logIndex),
    d0: (sign * BigInt.asIntN(256, word(l.data, 0))).toString(), d1: (sign * BigInt.asIntN(256, word(l.data, 1))).toString(), sqrt: word(l.data, 2).toString(),
  }
}
