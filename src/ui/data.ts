import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Address, Hex } from 'viem'
import { crewsAbi, erc20Abi } from '../chain/abis.ts'
import { ADDR, isEth, same } from '../chain/addresses.ts'
import { makeClient } from '../chain/client.ts'
import { CREWS, crewPower, loadCrews, loadPledges } from '../chain/crews.ts'
import { loadDepth, loadEthUsd, loadPool, type Pool } from '../chain/pools.ts'
import { hydrate, v3TokenIds } from '../chain/positions.ts'
import type { Swap } from '../chain/tape.ts'
import { useWallet } from './wallet.tsx'

export const client = makeClient(`${location.origin}/api/rpc`)

export type Side = { address: Address; symbol: string; name: string; logo: string | null; equity: boolean }
export type Span = { change: number | null; volume: number; buys: number; sells: number; traders: number | null }
export type Window = 'h1' | 'h6' | 'h24'
export type Market = {
  id: Hex; venue: 3 | 4; base: Side; quote: Side; priceUsd: number | null; change1h: number | null; change24h: number | null
  volume24h: number; liquidity: number; traders24h: number | null; trades24h: number; createdAt: string | null; fee: number | null
  h1: Span; h6: Span; h24: Span; trail: [number, number][]
}
export type Markets = { updatedAt: number; floor: number; seen: number; thin: number; unusable: number; partial: boolean; checked: boolean; markets: Market[] }

export async function get<T>(path: string): Promise<T> {
  const res = await fetch(path)
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? `The server answered ${res.status}.`)
  return body as T
}

const nothing: Span = { change: null, volume: 0, buys: 0, sells: 0, traders: null }
/** A copy cached before look-back windows existed has only the day's figures. */
export const withSpans = (m: Market): Market => ({ ...m, trail: m.trail ?? [], h1: m.h1 ?? { ...nothing, change: m.change1h }, h6: m.h6 ?? nothing, h24: m.h24 ?? { ...nothing, change: m.change24h, volume: m.volume24h, traders: m.traders24h } })
export const useMarkets = () => useQuery({ queryKey: ['markets'], queryFn: async () => { const r = await get<Markets>('/api/markets'); return { ...r, markets: r.markets.map(withSpans) } }, refetchInterval: 60_000, staleTime: 30_000 })
export const useBlock = () => useQuery({ queryKey: ['block'], queryFn: () => client.getBlockNumber({ cacheTime: 0 }), refetchInterval: 3000 })
export const useEthUsd = () => useQuery({ queryKey: ['ethusd'], queryFn: () => loadEthUsd(client), refetchInterval: 15_000 })
export const usePool = (id: Hex) => useQuery({ queryKey: ['pool', id], queryFn: () => loadPool(client, id), refetchInterval: 4000, retry: 1 })

export const useDepth = (pool: Pool | undefined, span: number, bars = 72, every = 60_000) =>
  useQuery({
    queryKey: ['depth', pool?.id, span, bars], enabled: !!pool, staleTime: every, refetchInterval: every,
    queryFn: () => loadDepth(client, pool!, span, bars), placeholderData: (prev) => prev,
  })

export type Tape = { head: number; time: number; from: number; swaps: Swap[] }
/** The pool's own Swap events, newest first. */
export const useTape = (id: Hex | undefined) =>
  useQuery({ queryKey: ['tape', id], enabled: !!id, queryFn: () => get<Tape>(`/api/trades?id=${id}`), refetchInterval: (q) => (q.state.error ? 12_000 : 4000), staleTime: 3000, retry: 1 })

/** How full the last hundred blocks were, the gas price, and the time between blocks. */
export const usePulse = () =>
  useQuery({
    queryKey: ['pulse'], refetchInterval: 4000,
    queryFn: async () => {
      const [fees, now] = await Promise.all([client.getFeeHistory({ blockCount: 100, rewardPercentiles: [] }), client.getBlock()])
      const then = await client.getBlock({ blockNumber: now.number - 2000n })
      return { block: now.number, fill: fees.gasUsedRatio, gas: Number(fees.baseFeePerGas.at(-1) ?? 0n) / 1e9, pace: Number(now.timestamp - then.timestamp) / 2000 }
    },
  })

export function useBalance(token: Address | undefined) {
  const { address } = useWallet()
  return useQuery({
    queryKey: ['balance', token, address], enabled: !!token && !!address, refetchInterval: 12_000,
    queryFn: () =>
      isEth(token!)
        ? client.getBalance({ address: address! })
        : client.readContract({ address: token!, abi: erc20Abi, functionName: 'balanceOf', args: [address!] }),
  })
}

// What this browser knows about a wallet's v4 positions: ids seen so far, and which slices of the
// chain are fully searched. Uniswap v4 has no way to list them from contract state.
const SPAN = 9_500_000
type Known = { ids: string[]; done: number[] }
const slot = (owner: string) => `offorbit.v4.${owner.toLowerCase()}`
const memory = new Map<string, Known>()
function known(owner: string): Known {
  const at = memory.get(slot(owner))
  if (at) return at
  let k: Known = { ids: [], done: [] }
  try {
    const x = JSON.parse(localStorage.getItem(slot(owner)) ?? 'null')
    if (Array.isArray(x?.ids) && Array.isArray(x?.done)) k = { ids: x.ids.filter((i: unknown) => /^\d+$/.test(String(i))), done: x.done.filter(Number.isInteger) }
  } catch { /* private mode */ }
  memory.set(slot(owner), k)
  return k
}
function learn(owner: string, ids: string[], part?: number): boolean {
  const k = known(owner)
  const next = { ids: [...new Set([...k.ids, ...ids])], done: part == null ? k.done : [...new Set([...k.done, part])] }
  memory.set(slot(owner), next)
  try { localStorage.setItem(slot(owner), JSON.stringify(next)) } catch { /* private mode */ }
  return next.ids.length > k.ids.length
}
/** Note the v4 ids a transaction just minted, so they show at once. */
export function rememberV4(owner: string, logs: readonly { address: string; topics: readonly string[] }[]) {
  const mine = logs.filter((l) => same(l.address, ADDR.v4Positions) && l.topics.length === 4 && l.topics[2]?.toLowerCase().endsWith(owner.slice(2).toLowerCase()))
  if (mine.length) learn(owner, mine.map((l) => BigInt(l.topics[3]).toString()))
}

export function usePositions() {
  const { address } = useWallet()
  const queries = useQueryClient()
  // Newest slice first, one at a time. It runs beside the list and feeds it, rather than holding it up,
  // and a retry carries on from the slices already searched.
  const search = useQuery({
    queryKey: ['v4-search', address], enabled: !!address, refetchInterval: 120_000, staleTime: 60_000, retry: 4, retryDelay: (n) => 1500 * 2 ** n,
    queryFn: async () => {
      const head = Number(await client.getBlockNumber())
      for (let part = Math.floor(head / SPAN); part >= 0; part--) {
        if (known(address!).done.includes(part)) continue
        const r = await get<{ ids: string[]; settled: boolean }>(`/api/v4-positions?owner=${address!.toLowerCase()}&part=${part}`)
        if (learn(address!, r.ids, r.settled ? part : undefined)) void queries.invalidateQueries({ queryKey: ['positions'] })
      }
      return true
    },
  })
  const list = useQuery({
    queryKey: ['positions', address], enabled: !!address, refetchInterval: 30_000,
    queryFn: async () => {
      const v3 = await v3TokenIds(client, address!)
      // Every id is checked against ownerOf before it is shown.
      return hydrate(client, [...v3.map((tokenId) => ({ venue: 3, tokenId })), ...known(address!).ids.toSorted((a, b) => Number(b) - Number(a)).slice(0, 200).map((x) => ({ venue: 4, tokenId: BigInt(x) }))], { fees: true, owner: address! })
    },
  })
  return { ...list, v4: search.isError ? 'failed' : search.isPending ? 'searching' : 'done', retryV4: search.refetch } as const
}

export const useCrews = () =>
  useQuery({ queryKey: ['crews'], enabled: !!CREWS, queryFn: () => loadCrews(client, CREWS!), refetchInterval: 12_000 })

/** Every crew with the ETH and USDG its members' pledged positions hold right now. */
export function useRanked() {
  const crews = useCrews()
  const eth = useEthUsd()
  // Leaving releases a member's pledges, so a crew without members has none to look up.
  const manned = crews.data?.filter((c) => c.members > 0n) ?? []
  const ids = manned.map((c) => c.id.toString()).join()
  const power = useQuery({
    queryKey: ['power', ids], enabled: !!CREWS && !!crews.data && !!eth.data, refetchInterval: 60_000,
    queryFn: async () => Object.fromEntries(await Promise.all(manned.map(async (c) => [c.id.toString(), crewPower(await loadPledges(client, CREWS!, c.id), eth.data!)] as const))),
    placeholderData: (prev) => prev,
  })
  const list = (crews.data ?? [])
    .map((c) => ({ ...c, power: c.members === 0n ? 0 : power.data?.[c.id.toString()] ?? null }))
    .sort((a, b) => (b.power ?? 0) - (a.power ?? 0) || Number(b.volume - a.volume) || Number(a.id - b.id))
  return { list, loading: crews.isPending && !!CREWS, error: crews.error }
}

export function useAccount() {
  const { address } = useWallet()
  return useQuery({
    queryKey: ['account', address], enabled: !!CREWS && !!address, refetchInterval: 12_000,
    queryFn: () => client.readContract({ address: CREWS!, abi: crewsAbi, functionName: 'getAccount', args: [address!] }),
  })
}
