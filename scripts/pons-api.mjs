// Launches coins through the Pons launch API. Pons pays the gas and the launch fee.
//
//   node --experimental-strip-types scripts/pons-api.mjs --coins POLLYKEY,BRRR --check
//   node --experimental-strip-types scripts/pons-api.mjs --coins POLLYKEY,BRRR
//
// The key comes from the macOS keychain (scripts/pons-key.sh stores it there) and is never printed. The API
// has no description field, so the website link goes to the page that says what these coins are and are not.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { COINS } from '../src/data/coins.ts'

const args = process.argv.slice(2)
const value = (name) => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : args[i + 1] }
const root = decodeURIComponent(new URL('..', import.meta.url).pathname)
const book = join(root, 'scripts/coins/pons-api.json')
const API = 'https://launchapi.ponsfamily.com/v1'
const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {})
const nap = (s) => new Promise((r) => setTimeout(r, s * 1000))
const say = (c, ...x) => console.log(`  ${c.padEnd(11)}`, ...x)
const key = execFileSync('security', ['find-generic-password', '-a', 'offorbit', '-s', 'offorbit-pons', '-w'], { encoding: 'utf8' }).trim()

async function api(path, body, id) {
  for (let go = 0; ; go++) {
    const res = await fetch(API + path, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(60_000), body: body && JSON.stringify(body),
      headers: { authorization: `Bearer ${key}`, 'user-agent': 'offorbit', accept: 'application/json', ...(body && { 'content-type': 'application/json' }), ...(id && { 'idempotency-key': id }) },
    })
    const out = await res.json().catch(() => ({}))
    if (res.ok) return out
    const { code = `http_${res.status}`, message = '', retry_after: wait } = out.error ?? {}
    // A short wait is the once-every-five-seconds rule. A long one is the daily limit, so stop there.
    if (wait && wait <= 30 && go < 6) { await nap(wait + 0.5); continue }
    throw Object.assign(new Error(`${code} ${message}`.trim()), { code, wait })
  }
}

const coins = value('coins').split(',').map((s) => {
  const c = COINS.find((x) => x.symbol === s.trim().toUpperCase())
  if (!c) throw new Error(`${s} is not in src/data/coins.ts`)
  return c
})
const limits = await api('/account/limits')
console.log('  Pons:', JSON.stringify({ today: limits.wallet_launches_today, next: limits.next_launch_in_secs, budget: limits.budget_remaining_usd }))

const done = { ...read(join(root, 'scripts/coins/pons.json')), ...read(book) }
for (const c of coins) {
  if (done[c.symbol]) { say(c.symbol, 'already launched', done[c.symbol]); continue }
  const body = {
    name: c.name, symbol: c.symbol, image_base64: readFileSync(join(root, 'public/coins', `${c.symbol.toLowerCase()}.png`)).toString('base64'),
    socials: { website: 'https://offorbit.app/launch' },
  }
  try {
    if (args.includes('--check')) { const p = await api('/launches/preview', body); say(c.symbol, 'passes', Object.keys(p).join(',')); continue }
    let l = await api('/launches', body, `offorbit-${c.symbol.toLowerCase()}`)
    while (!['confirmed', 'failed', 'expired'].includes(l.status)) { await nap(Math.max(1, (l.poll_after_ms ?? 2000) / 1000)); l = { ...l, ...(await api(`/launches/${l.id}`)) } }
    if (l.status !== 'confirmed') { say(c.symbol, l.status, l.error?.code ?? ''); continue }
    writeFileSync(book, `${JSON.stringify({ ...read(book), [c.symbol]: l.token }, null, 2)}\n`)
    say(c.symbol, 'live', l.token, l.tx_hash)
  } catch (e) {
    say(c.symbol, 'refused:', e.message, e.wait ? `(wait ${e.wait}s)` : '')
    if (e.wait > 30 || e.code === 'unauthorized') break
  }
}
