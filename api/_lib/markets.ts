import { decodeFunctionResult, encodeFunctionData, multicall3Abi, type Hex } from 'viem'
import { DEXS, getJson, rpcBatch } from './upstream.js'
import { trailOf } from './trail.js'

export const WETH = '0x0bd7d308f8e1639fab988df18a8011f41eacad73'
export const USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168'
const ZERO = '0x0000000000000000000000000000000000000000'
const POSM = '0x58daec3116aae6D93017bAAea7749052E8a04fA7' as const
const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11'
const BEACON_SLOT = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50'
const EQUITY_BEACON = 'e10b6f6b275de231345c20d14ab812db62151b00'

// Data providers give every Robinhood stock token the same feather. These are the companies' own marks,
// each looked at by hand and served from public/logos. A ticker that is not here shows its initials.
const STOCK_LOGOS = new Set('NVDA SPY GOOGL SPCX ANT MU GLD CRCL AAPL GME META QQQ COIN LLY TSLA MSFT AMZN MSTR PLTR HIMS AMC AMD INTC NFLX SNDK ORCL BABA TSM ASML AVGO BE CRWV USO SLV COST DIS UBER SBUX'.split(' '))

export type Side = { address: string; symbol: string; name: string; logo: string | null; equity: boolean }
/** One look-back window. Buys and sells are counted from the coin's side. */
export type Span = { change: number | null; volume: number; buys: number; sells: number; traders: number | null }
export type Market = {
  id: string; venue: 3 | 4; base: Side; quote: Side
  priceUsd: number | null; change1h: number | null; change24h: number | null
  volume24h: number; liquidity: number; traders24h: number | null; trades24h: number; createdAt: string | null; fee: number | null
  h1: Span; h6: Span; h24: Span
  /** Price at a few moments of the last day, as [hours ago, share of the price now], oldest first. */
  trail: [number, number][]
}

const num = (x: unknown) => { const n = Number(x); return Number.isFinite(n) ? n : null }
const ENT: Record<string, string> = { amp: '&', '#39': "'", quot: '"', lt: '<', gt: '>' }
const tidy = (s: unknown, max: number) => {
  const t = String(s ?? '').replace(/&(amp|#0?39|quot|lt|gt);/g, (_, e) => ENT[e.replace('#0', '#')] ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, '').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}
const cash = (a: string) => a === WETH || a === USDG || a === ZERO
const coin = (a: string) => (a === ZERO ? WETH : a) // ETH is wrapped in v3 pools and native in v4
const VENUES: Record<string, 3 | 4> = { 'uniswap-v3-robinhood': 3, 'uniswap-v4-robinhood': 4 }

function spanOf(key: string, pcts: any, volume: any, tx: any, turned: boolean): Span {
  const t = tx?.[key] ?? {}
  const [buys, sells] = [num(t.buys) ?? 0, num(t.sells) ?? 0]
  const wallets = t.unique_traders ?? (t.buyers == null ? null : Math.max(num(t.buyers) ?? 0, num(t.sellers) ?? 0))
  return { change: num(pcts?.[key] ?? undefined), volume: num(volume?.[key]) ?? 0, buys: turned ? sells : buys, sells: turned ? buys : sells, traders: num(wallets ?? undefined) }
}
const spansOf = (pcts: any, volume: any, tx: any, turned: boolean) => ({
  h1: spanOf('h1', pcts, volume, tx, turned), h6: spanOf('h6', pcts, volume, tx, turned), h24: spanOf('h24', pcts, volume, tx, turned),
})

export type Gecko = { data?: any[] | any; included?: any[] }

/** GeckoTerminal pools -> Uniswap markets, coin first and cash second. */
export function toMarkets(pages: Gecko[]): Market[] {
  const tokens = new Map<string, any>()
  const pools = new Map<string, any>()
  for (const p of pages) {
    for (const i of p.included ?? []) if (i.type === 'token') tokens.set(i.id, i.attributes)
    for (const d of [p.data ?? []].flat()) if (d?.type === 'pool') pools.set(d.id, d)
  }
  const side = (id: string): Side => {
    const t = tokens.get(id) ?? {}
    const address = String(t.address ?? id.split('_')[1] ?? '').toLowerCase()
    const eth = address === WETH || address === ZERO
    const logo = typeof t.image_url === 'string' && t.image_url.startsWith('https://') ? t.image_url : null
    return {
      address,
      symbol: eth ? 'ETH' : tidy(t.symbol, 14) || '?',
      name: eth ? 'Ether' : tidy(String(t.name ?? '').replace(/\s*•\s*Robinhood Token\s*$/i, ''), 48),
      logo, equity: false,
    }
  }
  const out: Market[] = []
  // USD price change is only published for whichever token a pool lists first.
  const change = new Map<string, { liq: number; pcts: any }>()
  for (const d of pools.values()) {
    const a = d.attributes
    const base = coin(String(d.relationships.base_token.data.id.split('_')[1]).toLowerCase())
    const liq = num(a.reserve_in_usd) ?? 0
    if (liq > (change.get(base)?.liq ?? 0)) {
      change.set(base, { liq, pcts: a.price_change_percentage })
    }
  }
  for (const d of pools.values()) {
    const venue = VENUES[d.relationships.dex.data.id]
    if (!venue) continue
    const a = d.attributes
    let base = side(d.relationships.base_token.data.id)
    let quote = side(d.relationships.quote_token.data.id)
    let priceUsd = num(a.base_token_price_usd)
    let pcts = a.price_change_percentage
    let turned = false
    if (base.address === USDG || (cash(base.address) && !cash(quote.address))) {
      ;[base, quote] = [quote, base]
      priceUsd = num(a.quote_token_price_usd)
      pcts = change.get(coin(base.address))?.pcts
      turned = true
    }
    const spans = spansOf(pcts, a.volume_usd, a.transactions, turned)
    const pct = /(\d+(?:\.\d+)?)%\s*$/.exec(String(a.name))
    out.push({
      id: String(a.address).toLowerCase(), venue, base, quote, priceUsd, change1h: spans.h1.change, change24h: spans.h24.change,
      volume24h: spans.h24.volume, liquidity: num(a.reserve_in_usd) ?? 0,
      traders24h: spans.h24.traders, trades24h: spans.h24.buys + spans.h24.sells,
      createdAt: a.pool_created_at ?? null, fee: pct ? Number(pct[1]) : null, ...spans, trail: trailOf(pcts),
    })
  }
  return out.filter((m) => m.base.symbol !== m.quote.symbol)
}

/** DexScreener pairs -> the same markets. It counts trades but not wallets, so traders stay unknown. */
export function fromDex(pairs: any[]): Market[] {
  const side = (t: any, logo: unknown): Side => {
    const address = String(t?.address ?? '').toLowerCase()
    const eth = address === WETH || address === ZERO
    return {
      address, symbol: eth ? 'ETH' : tidy(t?.symbol, 14) || '?',
      name: eth ? 'Ether' : tidy(String(t?.name ?? '').replace(/\s*•\s*Robinhood Token\s*$/i, ''), 48),
      logo: !eth && typeof logo === 'string' && logo.startsWith('https://') ? logo : null, equity: false,
    }
  }
  return pairs.flatMap((p): Market[] => {
    const venue = p?.labels?.includes('v3') ? 3 : p?.labels?.includes('v4') ? 4 : null
    if (p?.chainId !== 'robinhood' || p.dexId !== 'uniswap' || !venue) return []
    let base = side(p.baseToken, p.info?.imageUrl)
    let quote = side(p.quoteToken, null)
    let priceUsd = num(p.priceUsd)
    let turned = false
    if (base.address === USDG || (cash(base.address) && !cash(quote.address))) {
      const native = num(p.priceNative)
      ;[base, quote] = [quote, base]
      priceUsd = priceUsd && native ? priceUsd / native : null
      turned = true
    }
    const pcts = turned ? null : p.priceChange
    const spans = spansOf(pcts, p.volume, p.txns, turned)
    return [{
      id: String(p.pairAddress).toLowerCase(), venue, base, quote, priceUsd,
      change1h: spans.h1.change, change24h: spans.h24.change,
      volume24h: spans.h24.volume, liquidity: num(p.liquidity?.usd) ?? 0, traders24h: null,
      trades24h: spans.h24.buys + spans.h24.sells,
      createdAt: p.pairCreatedAt ? new Date(p.pairCreatedAt).toISOString() : null, fee: null, ...spans, trail: trailOf(pcts),
    }]
  }).filter((m) => m.base.symbol !== m.quote.symbol)
}

// Neither of these ever changes for a given pool or token, so each is read from the chain once.
const keys = new Map<string, { fee: number; hooked: boolean }>()
const beacons = new Map<string, boolean>()

/**
 * Check v4 pool keys and stock-token beacons on chain. Returns only pools a visitor can really use:
 * a v4 pool that could not be checked is left out, and a token that could not be checked gets no mark.
 */
export async function verify(markets: Market[]): Promise<{ kept: Market[]; unusable: number; checked: boolean }> {
  const v4 = markets.filter((m) => m.venue === 4)
  const tokens = [...new Set(markets.flatMap((m) => [m.base.address, m.quote.address]))].filter((a) => !cash(a))
  const selector = '0x86b6be7d' // poolKeys(bytes25)
  const askKeys = v4.filter((m) => !keys.has(m.id))
  const askTokens = tokens.filter((t) => !beacons.has(t))
  const word = (hex: string, i: number) => BigInt(`0x${hex.slice(2 + i * 64, 2 + (i + 1) * 64) || '0'}`)
  const ask = askKeys.length
    ? [{ method: 'eth_call', params: [{ to: MULTICALL, data: encodeFunctionData({ abi: multicall3Abi, functionName: 'aggregate3', args: [askKeys.map((m) => ({ target: POSM, allowFailure: true, callData: (selector + m.id.slice(2, 52).padEnd(64, '0')) as Hex }))] }) }, 'latest'] }]
    : []
  const res = await rpcBatch<Hex>([...ask, ...askTokens.map((t) => ({ method: 'eth_getStorageAt', params: [t, BEACON_SLOT, 'latest'] }))])
  if (ask.length && res[0]) {
    const back = decodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', data: res[0] })
    // An unknown pool can become known later, so only a real key is remembered.
    askKeys.forEach((m, i) => { const r = back[i]; if (r?.success && word(r.returnData, 3) !== 0n) keys.set(m.id, { fee: Number(word(r.returnData, 2)), hooked: word(r.returnData, 4) !== 0n }) })
  }
  const checked = !ask.length || !!res[0]
  askTokens.forEach((t, i) => { const r = res[ask.length + i]; if (r) beacons.set(t, r.toLowerCase().endsWith(EQUITY_BEACON)) })
  const bad = new Set<string>()
  for (const m of v4) {
    const k = keys.get(m.id)
    if (!k || k.hooked) bad.add(m.id)
    else m.fee = k.fee & 0x800000 ? null : k.fee / 10_000
  }
  const equities = new Set(tokens.filter((t) => beacons.get(t)))
  for (const s of markets.flatMap((m) => [m.base, m.quote])) {
    s.equity = equities.has(s.address)
    if (!s.equity) continue
    // The beacon proves who issued it, so here the ticker can be trusted.
    s.symbol = s.symbol.toUpperCase()
    s.logo = STOCK_LOGOS.has(s.symbol) ? `/logos/${s.symbol}.png` : null
  }
  await fillLogos(markets)
  return { kept: markets.filter((m) => !bad.has(m.id)), unusable: bad.size, checked }
}

/** Tokens the main source has no picture or name for, looked up by address so a namesake never slips in. */
async function fillLogos(markets: Market[]): Promise<void> {
  const sides = markets.flatMap((m) => [m.base, m.quote]).filter((s) => !s.equity && !cash(s.address) && (!s.logo || /^0x/i.test(s.symbol)))
  const ask = [...new Set(sides.map((s) => s.address))].slice(0, 30)
  if (!ask.length) return
  try {
    const pairs = await getJson<any[]>(`${DEXS}/tokens/v1/robinhood/${ask.join(',')}`)
    const found = new Map<string, { logo: string | null; symbol: string; name: string }>()
    for (const p of pairs ?? []) {
      const a = String(p?.baseToken?.address ?? '').toLowerCase()
      const url = p?.info?.imageUrl
      if (a && !found.get(a)?.logo) found.set(a, { logo: typeof url === 'string' && url.startsWith('https://') ? url : null, symbol: tidy(p.baseToken.symbol, 14), name: tidy(p.baseToken.name, 48) })
    }
    for (const s of sides) {
      const f = found.get(s.address)
      if (!f) continue
      s.logo ??= f.logo
      if (/^0x/i.test(s.symbol) && f.symbol) { s.symbol = f.symbol; s.name = f.name || s.name }
    }
  } catch { /* initials are fine */ }
}
