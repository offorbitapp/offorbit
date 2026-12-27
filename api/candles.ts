import { GECKO, getJson, json } from './_lib/upstream.js'

const FRAMES: Record<string, [string, number, number]> = {
  '5m': ['minute', 5, 60], '15m': ['minute', 15, 120], '1h': ['hour', 1, 300], '4h': ['hour', 4, 600], '1d': ['day', 1, 900],
}

/** Candles for `token` priced in the pool's other token. */
export async function GET(request: Request): Promise<Response> {
  const p = new URL(request.url).searchParams
  const id = p.get('id') ?? ''
  const token = p.get('token') ?? ''
  const frame = FRAMES[p.get('frame') ?? '1h']
  if (!/^0x([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(id) || !/^0x[0-9a-fA-F]{40}$/.test(token) || !frame) {
    return json({ error: 'pass id, token and frame' }, 'no-store', 400)
  }
  try {
    const [unit, aggregate, ttl] = frame
    const r = await getJson(`${GECKO}/pools/${id.toLowerCase()}/ohlcv/${unit}?aggregate=${aggregate}&limit=300&currency=token&token=${token.toLowerCase()}`)
    const rows: number[][] = r?.data?.attributes?.ohlcv_list ?? []
    const candles = rows
      .filter((c) => c.length >= 6 && c.slice(1, 5).every((x) => Number.isFinite(x) && x > 0))
      .map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
      .sort((a, b) => a.time - b.time)
      .filter((c, i, all) => !i || c.time !== all[i - 1].time)
    return json({ candles }, `public, s-maxage=${ttl}, stale-while-revalidate=${ttl * 6}`)
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    // GeckoTerminal has not picked the pool up yet, which is normal in its first minutes.
    if (/answered 404/.test(why)) return json({ candles: [] }, 'public, s-maxage=30')
    return json({ error: why }, 'no-store', 502)
  }
}
