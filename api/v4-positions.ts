import { RPCS, json, rpcRaw } from './_lib/upstream.js'

// Uniswap v4 position NFTs cannot be listed from contract state, so this reads the position manager's
// Transfer events to one owner, one slice of blocks per request. Only some nodes accept a slice this
// wide and they limit bursts, so the browser asks for slices one by one. A finished slice never
// changes and is cached for good. The browser checks ownerOf for every id before showing it.
const POSM = '0x58daec3116aae6D93017bAAea7749052E8a04fA7'
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const SPAN = 9_500_000
const LOG_RPCS = process.env.RPC_URLS ? RPCS : ['https://rpc.mainnet.chain.robinhood.com']

export async function GET(request: Request): Promise<Response> {
  const q = new URL(request.url).searchParams
  const owner = (q.get('owner') ?? '').toLowerCase()
  const part = q.get('part')
  if (!/^0x[0-9a-f]{40}$/.test(owner) || !/^\d{1,4}$/.test(part ?? '')) return json({ error: 'pass owner and part' }, 'no-store', 400)
  try {
    const head = Number(JSON.parse(await rpcRaw('{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}')).result)
    const from = Number(part) * SPAN
    if (from > head) return json({ ids: [], settled: false }, 'no-store')
    const to = Math.min(from + SPAN - 1, head)
    const r = JSON.parse(await rpcRaw(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'eth_getLogs',
      params: [{ address: POSM, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, topics: [TRANSFER, null, `0x${owner.slice(2).padStart(64, '0')}`] }],
    }), 15_000, LOG_RPCS))
    if (!Array.isArray(r.result)) throw new Error(r.error?.message ?? 'log query failed')
    const settled = from + SPAN - 1 < head - 10_000
    const ids = [...new Set(r.result.map((l: { topics: string[] }) => BigInt(l.topics[3]).toString()))]
    return json({ ids, settled }, settled ? 'public, max-age=86400, s-maxage=31536000, immutable' : 'no-store')
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 'no-store', 503)
  }
}
