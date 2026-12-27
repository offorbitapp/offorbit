import { USDG, WETH, fromDex, toMarkets, verify, type Gecko, type Market } from './_lib/markets.js'
import { DEXS, GECKO, getJson, json } from './_lib/upstream.js'

const FLOOR = 5_000
const CACHE = 'public, s-maxage=60, stale-while-revalidate=600'
let good: { at: number; body: unknown } | null = null

export async function GET(): Promise<Response> {
  if (good && Date.now() - good.at < 45_000) return json(good.body, CACHE)
  const q = 'sort=h24_tx_count_desc&include=base_token,quote_token,dex'
  const urls = [1, 2, 3].flatMap((p) => ['uniswap-v3-robinhood', 'uniswap-v4-robinhood'].map((d) => `${GECKO}/dexes/${d}/pools?page=${p}&${q}`))
  const res = await Promise.allSettled(urls.map((u) => getJson<Gecko>(u)))
  const pages = res.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  const partial = pages.length < urls.length
  let all: Market[] = toMarkets(pages)
  if (partial) {
    // Fill the gaps with the busiest pairs DexScreener knows. GeckoTerminal's rows win where both have one.
    const more = await Promise.allSettled([WETH, USDG].map((t) => getJson<any[]>(`${DEXS}/token-pairs/v1/robinhood/${t}`)))
    const have = new Set(all.map((m) => m.id))
    all = [...all, ...fromDex(more.flatMap((r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []))).filter((m) => !have.has(m.id) && have.add(m.id))]
  }
  if (!all.length) {
    if (good) return json(good.body, CACHE)
    return json({ error: 'GeckoTerminal and DexScreener are not answering right now.' }, 'no-store', 502)
  }
  const deep = all.filter((m) => m.liquidity >= FLOOR)
  const { kept, unusable, checked } = await verify(deep)
  if (!checked && good) return json(good.body, CACHE)
  const body = {
    updatedAt: Date.now(), floor: FLOOR, seen: all.length, thin: all.length - deep.length, unusable, partial, checked,
    markets: kept.sort((a, b) => b.volume24h - a.volume24h),
  }
  if (checked && !partial) good = { at: Date.now(), body }
  return json(body, partial || !checked ? 'public, s-maxage=15, stale-while-revalidate=300' : CACHE)
}
