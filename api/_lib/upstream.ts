export const RPCS = (process.env.RPC_URLS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
if (!RPCS.length) {
  RPCS.push('https://rpc.mainnet.chain.robinhood.com', 'https://4663.rpc.thirdweb.com', 'https://robinhood.drpc.org')
}

export const DEXS = 'https://api.dexscreener.com'
export const GECKO = 'https://api.geckoterminal.com/api/v2/networks/robinhood'

export function json(body: unknown, cache = 'no-store', status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, 'x-content-type-options': 'nosniff' },
  })
}

const memo = new Map<string, { at: number; body: unknown }>()
const flying = new Map<string, Promise<unknown>>()

/**
 * GET with a short memory. A copy under 30 seconds old is reused, one retry follows a rate limit, and
 * if the source still refuses, a copy up to `keep` old is served rather than nothing.
 */
export async function getJson<T = any>(url: string, { timeout = 6000, keep = 15 * 60_000, retry = true } = {}): Promise<T> {
  const old = memo.get(url)
  if (old && Date.now() - old.at < 30_000) return old.body as T
  const busy = flying.get(url)
  if (busy) return busy as Promise<T>
  const run = (async () => {
    for (let go = 0; ; go++) {
      try {
        const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeout) })
        if (res.ok) {
          const body = await res.json()
          if (memo.size > 400) memo.delete(memo.keys().next().value!)
          memo.set(url, { at: Date.now(), body })
          return body
        }
        if (res.status !== 429 || go || !retry) throw new Error(res.status === 429 ? `${new URL(url).host} is rate limiting requests.` : `${new URL(url).host} answered ${res.status}.`)
      } catch (e) {
        if (old && Date.now() - old.at < keep) return old.body
        throw e
      }
      await new Promise((r) => setTimeout(r, 1200))
    }
  })().finally(() => flying.delete(url))
  flying.set(url, run)
  return run as Promise<T>
}

/** Send one JSON-RPC body to each upstream in turn until one gives a usable answer. */
export async function rpcRaw(body: string, timeout = 9000, urls = RPCS): Promise<string> {
  const said = new Map<string, string>()
  // Two more passes after a pause, since a refusal is usually a passing rate limit.
  for (const [i, url] of [...urls, ...urls, ...urls].entries()) {
    if (i && i % urls.length === 0) await new Promise((r) => setTimeout(r, 400 + 500 * (i / urls.length) + Math.random() * 300))
    const host = new URL(url).host
    try {
      const res = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(timeout),
      })
      const text = await res.text()
      if (!res.ok || !/^\s*[[{]/.test(text)) { said.set(host, `${res.status} ${text.slice(0, 160)}`); continue }
      // Rate limits often arrive as a 200 with an error inside. Reverts (code 3) are real answers.
      if (/"code":\s*(-32005|-32016|-32029|429|15|35)\b/.test(text)) { said.set(host, text.slice(0, 220)); continue }
      return text
    } catch (e) {
      said.set(host, e instanceof Error ? e.message : String(e))
    }
  }
  console.warn('no node answered:', JSON.stringify([...said]))
  throw new Error('No Robinhood Chain node answered. Try again in a moment.')
}

export async function rpcBatch<T = any>(calls: { method: string; params: unknown[] }[]): Promise<(T | null)[]> {
  if (!calls.length) return []
  const out: (T | null)[] = new Array(calls.length).fill(null)
  const chunks: number[][] = []
  calls.forEach((_, i) => (i % 20 ? chunks[chunks.length - 1].push(i) : chunks.push([i])))
  // One at a time, because public nodes refuse bursts. Whatever stays unanswered is left null.
  for (const ids of chunks) {
    try {
      const text = await rpcRaw(JSON.stringify(ids.map((i) => ({ jsonrpc: '2.0', id: i, ...calls[i] }))), 6000)
      for (const r of JSON.parse(text)) if (r && r.result !== undefined) out[r.id] = r.result
    } catch (e) {
      console.warn('rpc batch failed:', e instanceof Error ? e.message : e)
    }
  }
  return out
}
