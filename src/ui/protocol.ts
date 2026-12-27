import { useQuery } from '@tanstack/react-query'
import { crewsAbi, erc20Abi, launchAbi } from '../chain/abis.ts'
import { isEth, same, ADDR } from '../chain/addresses.ts'
import { CREWS, passPrice } from '../chain/crews.ts'
import { DEPLOYMENTS } from '../chain/deployments.ts'
import { loadPonsCoins, type PonsRow } from '../chain/pons.ts'
import { loadToken } from '../chain/pools.ts'
import { client, get, useEthUsd, useRanked } from './data.ts'

export const PAD = DEPLOYMENTS.launch.address
const PAGE = 100

/** Every coin launched through the contract, newest first, with what its pool holds of the paired token now. */
export const useLaunches = () =>
  useQuery({
    queryKey: ['launches'], enabled: !!PAD, refetchInterval: 15_000,
    queryFn: async () => {
      const c = { address: PAD!, abi: launchAbi } as const
      const n = Number(await client.readContract({ ...c, functionName: 'launchCount' }))
      const pages = Array.from({ length: Math.ceil(Math.min(n, 500) / PAGE) }, (_, i) => Math.max(0, n - 500) + i * PAGE)
      const rows = (await Promise.all(pages.map((from) => client.readContract({ ...c, functionName: 'getLaunches', args: [BigInt(from), BigInt(PAGE)] }).then((r) => r.map((l, i) => ({ ...l, id: BigInt(from + i) })))))).flat()
      return (await Promise.all(rows.map(async (l) => {
        const pair = isEth(l.pair) ? ADDR.weth : l.pair
        const [token, quote, holds] = await Promise.all([loadToken(client, l.coin), loadToken(client, l.pair), client.readContract({ address: pair, abi: erc20Abi, functionName: 'balanceOf', args: [l.pool] })])
        return { ...l, token, quote, holds }
      }))).reverse()
    },
  })

/** The coins OFFORBIT put out on Pons, newest first, priced from their pools now. */
export const usePonsCoins = () =>
  useQuery({
    queryKey: ['pons'], refetchInterval: 15_000, placeholderData: (prev) => prev,
    queryFn: async () => loadPonsCoins(client, (await get<{ launches: PonsRow[] }>('/api/launches')).launches),
  })

/** One step in time: when it happened and by how much the count moved. */
export type Step = [time: number, by: number]
const day = 86_400
export const lately = (steps: Step[]) => { const from = Date.now() / 1000 - day; return steps.reduce((a, [t, n]) => a + (t >= from ? n : 0), 0) }

/** Everything the two OFFORBIT contracts can say about themselves. */
export function useProtocol() {
  const { list: crews, loading, error } = useRanked()
  const eth = useEthUsd().data
  const launches = useLaunches()
  const pons = usePonsCoins()
  const manned = crews.filter((c) => c.members > 0n)
  const ids = manned.map((c) => c.id.toString()).join()
  const more = useQuery({
    queryKey: ['protocol', ids, crews.length], enabled: !!CREWS && !loading && !error, refetchInterval: 20_000, placeholderData: (prev) => prev,
    queryFn: async () => {
      const c = { address: CREWS!, abi: crewsAbi } as const
      const n = Number(await client.readContract({ ...c, functionName: 'tradeCount' }))
      const from = Math.max(0, n - 1000)
      const pages = Array.from({ length: Math.ceil((n - from) / PAGE) }, (_, i) => from + i * PAGE)
      const [trades, members, pledges, held, start] = await Promise.all([
        Promise.all(pages.map((at) => client.readContract({ ...c, functionName: 'getTrades', args: [BigInt(at), BigInt(PAGE)] }))),
        Promise.all(manned.map((x) => client.readContract({ ...c, functionName: 'getMembers', args: [x.id] }))),
        Promise.all(manned.map((x) => client.readContract({ ...c, functionName: 'getPledges', args: [x.id] }))),
        client.getBalance({ address: CREWS! }),
        client.getBlock({ blockNumber: BigInt(DEPLOYMENTS.crews.block) }),
      ])
      return { trades: trades.flat(), members: members.flat(), pledges: pledges.flat(), held, start: Number(start.timestamp) }
    },
  })
  const add = (f: (c: (typeof crews)[number]) => bigint) => crews.reduce((a, c) => a + f(c), 0n)
  const trades = more.data?.trades ?? []
  const coins = launches.data ?? []
  const memes = pons.data ?? []
  return {
    crews, manned, eth, coins, trades, start: more.data?.start, held: more.data?.held, pledges: more.data?.pledges ?? [],
    ready: !loading && !error && !!more.data && !!launches.data && !pons.isPending, error: error ?? more.error ?? launches.error,
    /** Coins from the Launch page and from Pons together. Null when the Pons list could not be read. */
    launched: pons.data ? coins.length + memes.length : null, locked: coins.filter((l) => l.locked).length + memes.filter((l) => l.locked).length,
    members: add((c) => c.members), passes: add((c) => c.supply), volume: add((c) => c.volume), paid: add((c) => c.feesEarned), posts: add((c) => c.posts), swaps: add((c) => c.trades),
    /** What the pass curve would pay if every pass were sold back right now. */
    owed: add((c) => passPrice(0n, c.supply)),
    power: crews.reduce((a, c) => a + (c.power ?? 0), 0),
    inPools: coins.reduce((a, l) => a + (l.quote.symbol === 'ETH' ? Number(l.holds) / 1e18 * (eth ?? 0) : same(l.quote.address, ADDR.usdg) ? Number(l.holds) / 1e6 : 0), 0) + memes.reduce((a, l) => a + (Number(l.holds) / 1e18) * (eth ?? 0), 0),
    steps: {
      crews: crews.map((c): Step => [Number(c.foundedAt), 1]),
      members: (more.data?.members ?? []).map((m): Step => [Number(m.joinedAt), 1]),
      pledges: (more.data?.pledges ?? []).map((p): Step => [Number(p.time), 1]),
      volume: trades.map((t): Step => [Number(t.time), Number(t.value) / 1e18]),
      coins: [...coins, ...memes].map((l): Step => [Number(l.time), 1]),
    },
  }
}
