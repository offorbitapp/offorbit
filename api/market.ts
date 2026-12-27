import { fromDex, toMarkets, verify, type Gecko } from './_lib/markets.js'
import { DEXS, GECKO, getJson, json } from './_lib/upstream.js'

/** One pool by id, or a name search. */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const id = url.searchParams.get('id')
  const q = url.searchParams.get('q')?.trim()
  try {
    if (id) {
      if (!/^0x([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(id)) return json({ error: 'not a pool id' }, 'no-store', 400)
      const found = await getJson<Gecko>(`${GECKO}/pools/${id.toLowerCase()}?include=base_token,quote_token,dex`, { retry: false })
        .then((page) => toMarkets([page]))
        .catch(async () => fromDex((await getJson(`${DEXS}/latest/dex/pairs/robinhood/${id.toLowerCase()}`)).pairs ?? []))
      const { kept } = await verify(found)
      return json({ market: kept[0] ?? null }, 'public, s-maxage=20, stale-while-revalidate=120')
    }
    if (q && q.length <= 80) {
      const found = await getJson<Gecko>(`https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(q)}&network=robinhood&include=base_token,quote_token,dex&page=1`, { retry: false })
        .then((page) => toMarkets([page]))
        .catch(async () => fromDex((await getJson(`${DEXS}/latest/dex/search?q=${encodeURIComponent(q)}`)).pairs ?? []))
      const { kept } = await verify(found)
      return json({ markets: kept.sort((a, b) => b.liquidity - a.liquidity).slice(0, 12) }, 'public, s-maxage=60, stale-while-revalidate=600')
    }
    return json({ error: 'pass id or q' }, 'no-store', 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 'no-store', 502)
  }
}
