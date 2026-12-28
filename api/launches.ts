import { RPCS, json, rpcRaw } from './_lib/upstream.js'

// The coins OFFORBIT launched on ponsfamily.com, found two ways: the Pons factory's own launch event for
// coins our wallet sent, and Pons's public list for coins sent through its launch API. The page checks each
// one against the factory again before it shows it.
const FACTORY = '0x134216dE473810945cD63d6c874e7a5c42E64ced'
const SENDER = '0xf7949ae881ebba4760c733b39f944e228dab3f94'
const ACCOUNT = '0x17ec64d67473eaf8d250e82499312b7eec9bfa3b' // owns the Pons launch API key
const LAUNCHED = '0x842c5bda411a0e2bd89d5c6ff6127908991b5ace838b8ffea29341800846f331' // TokenLaunchedInstant
const FIRST = 147_476_000 // just before our first launch
const STEP = 900_000
const NARROW = 90_000 // the node allows 100,000 blocks when a query names several coins
const WIDE = process.env.RPC_URLS ? RPCS : ['https://rpc.mainnet.chain.robinhood.com']
const CACHE = 'public, s-maxage=15, stale-while-revalidate=300'
const pad = (a: string) => `0x${a.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`
const hex = (n: number) => `0x${n.toString(16)}`

type Row = { token: string; position: string; tick: number; block: number }
type Log = { topics: string[]; data: string; blockNumber: string }
const found = new Map<string, Row>()
let next = FIRST

async function logs(topics: unknown[], from: number, to: number): Promise<Log[]> {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getLogs', params: [{ address: FACTORY, topics, fromBlock: hex(from), toBlock: hex(to) }] })
  const r = JSON.parse(await rpcRaw(body, 8000, WIDE))
  if (!Array.isArray(r.result)) throw new Error(r.error?.message ?? 'log query failed')
  return r.result
}
const keep = (all: Log[]) => {
  for (const l of all) {
    const token = `0x${l.topics[1].slice(26)}`
    // After the config id come the position number and the pool's opening tick, a signed 24 bit number.
    const tick = parseInt(l.data.slice(188, 194), 16)
    found.set(token, { token, position: BigInt(`0x${l.data.slice(66, 130)}`).toString(), tick: tick >= 0x800000 ? tick - 0x1000000 : tick, block: Number(l.blockNumber) })
  }
}

type Listed = { token: string; block: number }
async function listed(): Promise<Listed[]> {
  const out: Listed[] = []
  let cursor = ''
  for (let page = 0; page < 5; page++) {
    const res = await fetch(`https://launchapi.ponsfamily.com/v1/wallets/${ACCOUNT}/launches?limit=100${cursor && `&cursor=${encodeURIComponent(cursor)}`}`, { headers: { accept: 'application/json', 'user-agent': 'offorbit' }, signal: AbortSignal.timeout(6000) })
    if (!res.ok) throw new Error(`Pons answered ${res.status}`)
    const body = (await res.json()) as { launches?: { token?: string; block?: number }[]; next_cursor?: string | null }
    out.push(...(body.launches ?? []).map((l) => ({ token: String(l.token ?? '').toLowerCase(), block: Number(l.block) })).filter((l) => /^0x[0-9a-f]{40}$/.test(l.token) && Number.isSafeInteger(l.block)))
    if (!body.next_cursor) break
    cursor = body.next_cursor
  }
  return out
}

export async function GET(): Promise<Response> {
  const trouble: string[] = []
  try {
    const head = Number(JSON.parse(await rpcRaw('{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}')).result)
    while (next <= head) {
      const to = Math.min(head, next + STEP - 1)
      keep(await logs([LAUNCHED, null, pad(SENDER)], next, to))
      next = to + 1
    }
    const more = (await listed().catch((e) => { trouble.push(String(e?.message ?? e)); return [] })).filter((l) => !found.has(l.token) && l.block >= FIRST && l.block <= head).sort((a, b) => a.block - b.block)
    // Pons's list has no position number, so the launch event is looked up by coin, in the blocks the list names.
    while (more.length) {
      const near = more.filter((l) => l.block < more[0].block + NARROW)
      more.splice(0, near.length)
      keep(await logs([LAUNCHED, near.map((l) => pad(l.token))], near[0].block, near.at(-1)!.block))
      const lost = near.filter((l) => !found.has(l.token)).length
      if (lost) trouble.push(`${lost} listed coins have no launch event in their block`)
    }
  } catch (e) {
    trouble.push(e instanceof Error ? e.message : String(e))
    if (!found.size) return json({ error: 'The launch list could not be read from the chain just now.' }, 'no-store', 502)
  }
  if (trouble.length) console.warn('launches:', trouble.join('; '))
  return json({ launches: [...found.values()].sort((a, b) => b.block - a.block) }, trouble.length ? 'public, s-maxage=5, stale-while-revalidate=300' : CACHE)
}
