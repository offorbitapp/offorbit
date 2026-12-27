import { json, rpcRaw } from './_lib/upstream.js'

// Read-only relay. Transactions are broadcast by the visitor's own wallet, never from here.
const ALLOWED = new Set([
  'eth_call', 'eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_getCode', 'eth_getStorageAt', 'eth_gasPrice',
  'eth_estimateGas', 'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_getBlockByNumber', 'eth_getTransactionReceipt',
  'eth_getTransactionByHash', 'eth_getTransactionCount',
])

export async function POST(request: Request): Promise<Response> {
  const text = await request.text()
  if (text.length > 400_000) return json({ error: 'request too large' }, 'no-store', 413)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return json({ error: 'not JSON' }, 'no-store', 400)
  }
  const calls = Array.isArray(body) ? body : [body]
  if (!calls.length || calls.length > 25) return json({ error: 'send 1 to 25 calls' }, 'no-store', 400)
  for (const c of calls as { method?: string }[]) {
    if (!c || !ALLOWED.has(String(c.method))) return json({ error: `method not allowed: ${String(c?.method).slice(0, 40)}` }, 'no-store', 403)
  }
  try {
    return new Response(await rpcRaw(text, 9000, process.env.FORK_RPC ? [process.env.FORK_RPC] : undefined), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 'no-store', 502)
  }
}
