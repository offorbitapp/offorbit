import type { Address, PublicClient } from 'viem'
import { crewsAbi } from './abis.ts'
import { DEPLOYMENTS } from './deployments.ts'
import { cashValueEth, hydrate, type Position } from './positions.ts'

export const CREWS = DEPLOYMENTS.crews.address
export const PASS_STEP = 100_000_000_000_000n // 0.0001 ETH

export type Crew = {
  id: bigint; captain: Address; foundedAt: bigint; members: bigint; supply: bigint; holders: bigint
  feesEarned: bigint; volume: bigint; posts: bigint; trades: bigint; name: string; motto: string
}

/** Mirror of the contract's price(): the sum of n * PASS_STEP for n in [supply, supply + amount). */
export const passPrice = (supply: bigint, amount: bigint) =>
  amount === 0n ? 0n : PASS_STEP * (amount * supply + (amount * (amount - 1n)) / 2n)

const at = (address: Address) => ({ address, abi: crewsAbi }) as const

export async function loadCrews(client: PublicClient, address: Address): Promise<Crew[]> {
  const n = Number(await client.readContract({ ...at(address), functionName: 'crewCount' }))
  const pages = Array.from({ length: Math.ceil(n / 50) }, (_, i) => 1 + i * 50)
  const res = await Promise.all(pages.map((from) => client.readContract({ ...at(address), functionName: 'getCrews', args: [BigInt(from), 50n] })))
  return res.flat() as Crew[]
}

export type Pledged = Position & { stale: boolean }

export async function loadPledges(client: PublicClient, address: Address, crewId: bigint): Promise<Pledged[]> {
  const list = await client.readContract({ ...at(address), functionName: 'getPledges', args: [crewId] })
  const positions = await hydrate(client, list.map((p) => ({ venue: p.venue, tokenId: p.tokenId })))
  return positions.map((p) => {
    const row = list.find((x) => x.venue === p.venue && x.tokenId === p.tokenId)!
    // A sold position keeps its pledge until someone clears it, so it counts for nothing here.
    return { ...p, stale: row.who.toLowerCase() !== p.owner.toLowerCase() }
  })
}

export const crewPower = (pledges: Pledged[], ethUsd: number) =>
  pledges.reduce((sum, p) => sum + (p.stale ? 0 : cashValueEth(p, ethUsd)), 0)
