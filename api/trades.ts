import { RPCS, json, rpcBatch, rpcRaw } from './_lib/upstream.js'
import { decodeSwap, swapFilter, type Log, type Swap } from './_lib/swaps.js'

// The newest swaps of one pool, read from its Swap events. A quiet pool needs a long look back and a
// busy one a short look, so the search widens until it has enough or has covered about a day and a half.
const KEEP = 120
const ENOUGH = 60
const REACH = [900, 9_000, 90_000, 900_000]
const NARROW = 900 // the widest range every node accepts
const WIDE = process.env.RPC_URLS ? RPCS : ['https://rpc.mainnet.chain.robinhood.com']
const hex = (n: number) => `0x${n.toString(16)}`

type Tape = { head: number; time: number; from: number; swaps: Swap[] }
const tapes = new Map<string, Tape>()

async function logs(id: string, from: number, to: number): Promise<Log[]> {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getLogs', params: [{ ...swapFilter(id), fromBlock: hex(from), toBlock: hex(to) }] })
  const r = JSON.parse(await rpcRaw(body, 8000, to - from < NARROW ? RPCS : WIDE))
  if (!Array.isArray(r.result)) throw new Error(r.error?.message ?? 'log query failed')
  return r.result
}

export async function GET(request: Request): Promise<Response> {
  const id = (new URL(request.url).searchParams.get('id') ?? '').toLowerCase()
  if (!/^0x([0-9a-f]{40}|[0-9a-f]{64})$/.test(id)) return json({ error: 'pass a pool id' }, 'no-store', 400)
  try {
    const top = JSON.parse(await rpcRaw('{"jsonrpc":"2.0","id":1,"method":"eth_getBlockByNumber","params":["latest",false]}')).result
    const head = Number(top.number)
    const time = Number(top.timestamp)
    const old = tapes.get(id)
    let tape: Tape
    if (old && head <= old.head) tape = old
    else {
      let from = head + 1
      let found: Log[] = []
      if (old && head - old.head < 90_000) {
        from = old.head + 1
        found = await logs(id, from, head)
      } else {
        for (const reach of REACH) {
          const start = Math.max(0, head - reach + 1)
          try {
            found = [...(await logs(id, start, from - 1)), ...found]
          } catch (e) {
            // The near past is worth showing even when no node will search further back.
            if (from > head) throw e
            break
          }
          from = start
          if (found.length >= ENOUGH) break
        }
      }
      found = found.slice(-KEEP)
      // Blocks come at a steady pace, so two known times place everything between them to within a second or so.
      let timeAt = (_: number) => time
      if (found.length && !(Number(found[0].blockTimestamp ?? 0) > 0)) {
        const first = Number(found[0].blockNumber)
        const at = old && old.head < first && head - old.head < 90_000 ? old : null
        const b = at ? { number: at.head, timestamp: at.time } : (await rpcBatch([{ method: 'eth_getBlockByNumber', params: [hex(first), false] }]))[0]
        if (b) timeAt = (n) => Math.round(Number(b.timestamp) + ((time - Number(b.timestamp)) * (n - Number(b.number))) / Math.max(1, head - Number(b.number)))
      }
      const fresh = found.map((l) => decodeSwap(id, l, timeAt)).reverse()
      const have = new Set(fresh.map((s) => `${s.tx}${s.log}`))
      const kept = old && head - old.head < 90_000 ? old.swaps.filter((s) => !have.has(`${s.tx}${s.log}`)) : []
      tape = { head, time, from: kept.length ? old!.from : from, swaps: [...fresh, ...kept].slice(0, KEEP) }
      if (tapes.size > 200) tapes.delete(tapes.keys().next().value!)
      tapes.set(id, tape)
    }
    return json(tape, 'public, s-maxage=3, stale-while-revalidate=20')
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 'no-store', 502)
  }
}
