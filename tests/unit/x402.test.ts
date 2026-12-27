import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { hashDomain, hashTypedData, recoverTypedDataAddress, serializeSignature, parseSignature, type Hex, type PublicClient } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { ADDR } from '../../src/chain/addresses.ts'
import { PayError, chooseOffer, fromHeader, payOnce, paymentHeader, toHeader, transferData, usdgOn, type Authorization, type Fate, type Offer, type Step, type TransferData } from '../../src/chain/x402.ts'

const spec = JSON.parse(readFileSync(new URL('./x402.fixture.json', import.meta.url), 'utf8')) as Record<'required' | 'signature' | 'settled' | 'failed', string>

// The three offers OffRouter sent for this exact kind of call on 27 December 2026.
const payTo = '0x83729882916358BA0136999eD05F64F63E7CE0bb'
const base = { scheme: 'exact', network: 'eip155:8453', asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', amount: '1000', payTo, maxTimeoutSeconds: 60, extra: { name: 'USD Coin', version: '2' } }
const arc = { scheme: 'exact', network: 'eip155:5042', asset: '0x3600000000000000000000000000000000000000', amount: '616', payTo, maxTimeoutSeconds: 604900, extra: { name: 'GatewayWalletBatched', version: '1', verifyingContract: '0x77777777Dcc4d5A8B6E418Fd04D8997ef11000eE' } }
const usdg = { scheme: 'exact', network: 'eip155:4663', asset: ADDR.usdg, amount: '10000', payTo, maxTimeoutSeconds: 60, extra: { name: 'Global Dollar', version: '1' } } as Offer
const resource = { url: 'https://offrouter.org/v1/chat/completions', description: 'Private “chat”', mimeType: 'application/json' }
const required = (...accepts: unknown[]) => ({ x402Version: 2, error: 'PAYMENT-SIGNATURE header is required', resource, accepts, extensions: { bazaar: { info: {} } } })
const refused = (accepts: unknown[], why: RegExp) => assert.throws(() => chooseOffer(required(...accepts)), (e) => e instanceof PayError && !e.open && why.test(e.message))

test('only USDG on Robinhood Chain is chosen, wherever it stands in the list', () => {
  assert.equal(chooseOffer(required(base, arc, usdg)), usdg)
  assert.equal(chooseOffer(required(usdg, base)), usdg)
  assert.equal(chooseOffer(required({ ...usdg, asset: usdg.asset.toLowerCase() })).amount, '10000')
})

test('a wrong chain, a wrong token, another scheme or an empty list is refused', () => {
  for (const list of [[], [base, arc], [{ ...usdg, network: 'eip155:46630' }], [{ ...usdg, network: 'eip155:1' }], [{ ...usdg, asset: ADDR.weth }], [{ ...usdg, scheme: 'upto' }], [null, 'usdg']]) refused(list, /did not offer to take USDG/)
  assert.throws(() => chooseOffer(fromHeader(spec.required)), /did not offer to take USDG/)
})

test('anything over one cent is refused, and the price is named', () => {
  assert.equal(chooseOffer(required({ ...usdg, amount: '10000' })).amount, '10000')
  refused([{ ...usdg, amount: '10001' }], /\$0\.010001 .* \$0\.01 limit/)
  refused([{ ...usdg, amount: '2500000' }], /\$2\.50/)
  assert.equal(chooseOffer(required({ ...usdg, amount: '20000' }, { ...usdg, amount: '9000' })).amount, '9000')
})

test('a malformed offer is refused, never repaired', () => {
  const bad = [{ amount: '0' }, { amount: '-1' }, { amount: '1e4' }, { amount: '0x10' }, { amount: 10000 }, { amount: undefined }, { payTo: '0x12' }, { payTo: '0x0000000000000000000000000000000000000000' },
    { maxTimeoutSeconds: 0 }, { maxTimeoutSeconds: '60' }, { extra: undefined }, { extra: { name: 'Global Dollar' } }, { extra: { name: 'Global Dollar', version: '1', assetTransferMethod: 'permit2' } }]
  for (const b of bad) refused([{ ...usdg, ...b }], /cannot read/)
  for (const r of [null, undefined, 'x', {}, { x402Version: 1, accepts: [usdg] }, { x402Version: 2 }, { x402Version: 2, accepts: usdg }]) assert.throws(() => chooseOffer(r), /cannot read/)
})

test('headers and typed data reproduce the example in the x402 specification', async () => {
  const asked = fromHeader(spec.required) as { accepts: Offer[]; resource: unknown }
  const paid = fromHeader(spec.signature) as { payload: { signature: Hex; authorization: Authorization } }
  const { signature, authorization } = paid.payload
  assert.equal(paymentHeader(asked, asked.accepts[0], authorization, signature), spec.signature)
  // The example is signed for real, so the address only comes back if every typed field is right.
  assert.equal(await recoverTypedDataAddress({ ...transferData(asked.accepts[0], authorization), signature }), authorization.from)
})

test('the typed data for USDG is exactly an EIP-3009 transfer', () => {
  const a: Authorization = { from: '0x857b06519E91e3A54538791bDbb0E22373e36b66', to: payTo, value: '10000', validAfter: '0', validBefore: '1798366705', nonce: `0x${'ab'.repeat(32)}` }
  const d = transferData(usdg, a)
  assert.deepEqual(d.domain, { name: 'Global Dollar', version: '1', chainId: 4663, verifyingContract: ADDR.usdg })
  assert.deepEqual(d.message, { from: a.from, to: payTo, value: 10000n, validAfter: 0n, validBefore: 1798366705n, nonce: a.nonce })
  assert.equal(d.types.TransferWithAuthorization.map((f) => `${f.type} ${f.name}`).join(), 'address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce')
  // DOMAIN_SEPARATOR() of the USDG contract, read at block 147614537.
  assert.equal(hashDomain({ domain: { ...d.domain, chainId: 4663n }, types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }] } }), SEPARATOR)
})

test('headers survive text outside ASCII', () => assert.deepEqual(fromHeader(toHeader(required(usdg))), required(usdg)))

// ---- one request, start to finish, against a scripted server ----

const SEPARATOR = '0x7a3d7400b27830f4f91c2c16a082486d67c1befecaec2f53b33f1f35d5b62036'
const TYPEHASH = '0x7c7c6cdb67a18743f49ec6fa9b35f50d52ed05cbed4cc592e13b44501c1a2267'
const NOW = 1_798_366_645
const URL_ = 'https://offrouter.org/v1/chat/completions'
const ask = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"model":"gpt-oss-120b"}' }
type Reply = Response | Error | (() => Response)
const price = (...accepts: unknown[]) => new Response('{}', { status: 402, headers: { 'PAYMENT-REQUIRED': toHeader(required(...(accepts.length ? accepts : [base, arc, usdg]))) } })
const no = (status: number, code: string, error = 'why', headers = {}) => Response.json({ x402Version: 2, error, code, accepts: [] }, { status, headers })

function stage(replies: Reply[], o: { fate?: Fate | Error; sign?: (d: TransferData) => Promise<Hex>; signing?: number; device?: number; chain?: number; check?: Error } = {}) {
  const me = privateKeyToAccount(generatePrivateKey())
  const seen: { payment: string | null; init: RequestInit }[] = [], waits: number[] = [], steps: Step[] = [], signed: TransferData[] = []
  let clock = (o.device ?? NOW) * 1000
  const pay = payOnce({
    from: me.address, now: () => clock, say: (s) => steps.push(s), wait: async (ms) => { waits.push(ms); clock += ms },
    sign: async (d) => { signed.push(d); clock += (o.signing ?? 1) * 1000; return o.sign ? o.sign(d) : me.signTypedData(d) },
    token: { check: async () => { if (o.check) throw o.check; return o.chain ?? NOW }, fate: async () => { if (o.fate instanceof Error) throw o.fate; return o.fate ?? 'open' } },
    fetch: (async (_: string, init: RequestInit) => {
      seen.push({ payment: new Headers(init.headers).get('PAYMENT-SIGNATURE'), init })
      const r = replies.shift()
      if (!r) throw new Error('the script has run out')
      if (r instanceof Error) throw r
      return typeof r === 'function' ? r() : r
    }) as typeof fetch,
  })
  /** What must hold in every test: at most one signature, and only that one payment ever leaves the page. */
  const one = () => { assert.ok(signed.length <= 1); assert.ok(new Set(seen.map((s) => s.payment).filter(Boolean)).size <= 1) }
  return { me, pay, seen, waits, steps, signed, one }
}
const fails = (p: Promise<unknown>, why: RegExp, open: boolean) => assert.rejects(p, (e) => { assert.ok(e instanceof PayError, String(e)); assert.match(e.message, why); assert.equal(e.open, open); return true })

test('a 402 is settled with one signature that recovers to the wallet', async () => {
  const s = stage([price(), Response.json({ ok: 1 }, { headers: { 'x-offrouter-charge-usd': '0.000213' } })])
  const res = await s.pay(URL_, ask)
  assert.deepEqual([res.status, res.headers.get('x-offrouter-charge-usd'), await res.json()], [200, '0.000213', { ok: 1 }])
  assert.deepEqual(s.seen.map((x) => x.payment !== null), [false, true])
  assert.ok(s.seen.every((x) => x.init.body === ask.body && x.init.method === 'POST' && x.init.redirect === 'error' && new Headers(x.init.headers).get('content-type') === 'application/json'))
  const p = fromHeader(s.seen[1].payment!) as { x402Version: number; resource: unknown; accepted: Offer; payload: { signature: Hex; authorization: Authorization }; extensions: unknown }
  assert.deepEqual([p.x402Version, p.accepted, p.resource, p.extensions], [2, usdg, resource, { bazaar: { info: {} } }])
  const a = p.payload.authorization
  assert.deepEqual([a.from, a.to, a.value, a.validAfter, a.validBefore], [s.me.address, payTo, '10000', '0', String(NOW + 60)])
  assert.equal(await recoverTypedDataAddress({ ...transferData(usdg, a), signature: p.payload.signature }), s.me.address)
  assert.equal(hashTypedData(s.signed[0]), hashTypedData(transferData(usdg, a)))
  assert.deepEqual(s.steps, ['price', 'sign', 'answer'])
  s.one()
})

test('every payment has its own nonce', async () => {
  const nonces = await Promise.all([1, 2, 3].map(async () => { const s = stage([price(), new Response('{}')]); await s.pay(URL_, ask); return s.signed[0].message.nonce }))
  assert.ok(new Set(nonces).size === 3 && nonces.every((n) => /^0x[0-9a-f]{64}$/.test(n)))
})

test('nothing is signed when the price is wrong, the token check fails or no payment is needed', async () => {
  for (const [replies, why, check] of [
    [[price(base, arc)], /did not offer/], [[price({ ...usdg, amount: '10001' })], /limit/], [[new Response('<html>', { status: 402 })], /cannot read/],
    [[new Response('{}', { status: 402, headers: { 'PAYMENT-REQUIRED': 'not base64!' } })], /cannot read/],
    [[no(503, 'down')], /answered 503\. Nothing was paid/], [[new TypeError('Failed to fetch')], /could not be reached\. Nothing was paid/],
    [[price()], /USDG/, new PayError('This wallet does not hold the $0.01 in USDG')],
  ] as [Reply[], RegExp, Error?][]) {
    const s = stage(replies, { check })
    await fails(s.pay(URL_, ask), why, false)
    assert.deepEqual([s.signed.length, s.seen.length], [0, 1])
  }
  const free = stage([Response.json({ ok: 1 })])
  assert.equal((await free.pay(URL_, ask)).status, 200)
  assert.equal(free.signed.length, 0)
})

test('the price is read from the body when the header is missing', async () => {
  const s = stage([Response.json(required(usdg), { status: 402 }), new Response('{}')])
  assert.equal((await s.pay(URL_, ask)).status, 200)
  s.one()
})

test('a declined signature sends nothing and spends the payer', async () => {
  const s = stage([price(), new Response('{}')], { sign: async () => { throw Object.assign(new Error('User rejected the request.'), { code: 4001 }) } })
  await assert.rejects(s.pay(URL_, ask), { code: 4001 })
  await fails(s.pay(URL_, ask), /another request/, false)
  assert.deepEqual([s.seen.length, s.signed.length], [1, 1])
})

test('a signature that is late, not from this wallet or not a plain one is never sent', async () => {
  const other = privateKeyToAccount(generatePrivateKey())
  for (const [o, why] of [
    [{ signing: 55 }, /came too late/], [{ sign: (d: TransferData) => other.signTypedData(d) }, /plain wallets/],
    [{ sign: async () => `0x${'12'.repeat(200)}` as Hex }, /plain wallets/], [{ sign: async () => '0x' as Hex }, /plain wallets/],
  ] as const) {
    const s = stage([price(), new Response('{}')], o)
    await fails(s.pay(URL_, ask), why, false)
    assert.equal(s.seen.length, 1)
  }
})

test('a wallet that ends its signature with 0 or 1 is sent as 27 or 28', async () => {
  const me = privateKeyToAccount(generatePrivateKey())
  const zeroed = async (d: TransferData) => { const { r, s, yParity } = parseSignature(await me.signTypedData(d)); return `${serializeSignature({ r, s, yParity }).slice(0, -2)}0${yParity}` as Hex }
  let sent = ''
  const pay = payOnce({
    from: me.address, sign: zeroed, now: () => NOW * 1000, token: { check: async () => NOW, fate: async () => 'open' },
    fetch: (async (_: string, init: RequestInit) => { const h = new Headers(init.headers).get('PAYMENT-SIGNATURE'); if (!h) return price(); sent = h; return new Response('{}') }) as typeof fetch,
  })
  await pay(URL_, ask)
  assert.match((fromHeader(sent) as { payload: { signature: Hex } }).payload.signature, /(1b|1c)$/)
})

test('a payment runs out on time even when the device clock is wrong', async () => {
  for (const [device, chain, from] of [[NOW, NOW - 2, NOW], [NOW - 3600, NOW, NOW], [NOW + 3600, NOW, NOW + 60]]) {
    const s = stage([price(), new Response('{}')], { device, chain })
    await s.pay(URL_, ask)
    assert.equal(s.signed[0].message.validBefore, BigInt(from + 60))
  }
  const long = stage([price({ ...usdg, maxTimeoutSeconds: 604900 }), new Response('{}')])
  await long.pay(URL_, ask)
  assert.equal(long.signed[0].message.validBefore, BigInt(NOW + 300))
})

test('settlement_pending waits as told and sends the same payment again', async () => {
  const s = stage([price(), no(402, 'settlement_pending', 'pending', { 'Retry-After': '5' }), no(402, 'settlement_pending', 'pending'), no(402, 'settlement_pending', 'pending', { 'Retry-After': '9999' }), Response.json({ ok: 1 })])
  assert.equal((await s.pay(URL_, ask)).status, 200)
  assert.deepEqual(s.waits, [5000, 3000, 20000])
  assert.equal(s.seen.length, 5)
  assert.equal(s.signed.length, 1)
  assert.deepEqual(s.steps, ['price', 'sign', 'answer', 'confirm', 'confirm', 'confirm'])
  s.one()
})

test('a payment that never confirms gives up, and trying again sends that same payment', async () => {
  const s = stage([price(), ...Array.from({ length: 120 }, () => () => no(402, 'settlement_pending'))], { fate: 'open' })
  await fails(s.pay(URL_, ask), /not confirmed yet.*may still go through.*never a second/, true)
  const before = s.seen.length
  assert.ok(before < 50)
  await fails(s.pay(URL_, ask), /not confirmed yet/, true)
  assert.ok(s.seen.length > before && s.signed.length === 1)
  s.one()
})

test('a lost connection sends the same payment again, then asks the chain what happened', async () => {
  const back = stage([price(), new TypeError('Failed to fetch'), Response.json({ ok: 1 })])
  assert.equal((await back.pay(URL_, ask)).status, 200)
  back.one()
  const lost = () => [price(), ...Array.from({ length: 3 }, () => new TypeError('Failed to fetch')), Response.json({ ok: 1 })] as Reply[]
  const s = stage(lost(), { fate: 'taken' })
  await fails(s.pay(URL_, ask), /connection.*lost.*\$0\.01 was taken.*never a second/, true)
  assert.equal((await s.pay(URL_, ask)).status, 200)
  assert.equal(s.seen.length, 5)
  s.one()
  await fails(stage(lost(), { fate: 'void' }).pay(URL_, ask), /nothing was paid/, false)
  await fails(stage(lost(), { fate: new Error('no node') }).pay(URL_, ask), /may still go through/, true)
})

test('an answer that breaks off half way is asked for again with the same payment', async () => {
  const torn = () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array([123])); c.error(new TypeError('network error')) } }))
  const s = stage([price(), torn, Response.json({ ok: 1 })])
  assert.deepEqual(await (await s.pay(URL_, ask)).json(), { ok: 1 })
  s.one()
})

test('a refusal after paying is final once the chain has settled it, and never signs again', async () => {
  for (const [reply, fate, why, open] of [
    [no(402, 'verify_invalid', 'insufficient balance.'), 'void', /did not accept the payment: insufficient balance\. .*nothing was paid/, false],
    [no(402, 'verify_invalid', 'insufficient balance'), 'open', /did not accept.*may still go through/, true],
    [no(402, 'terms_mismatch'), 'void', /did not accept the payment: why\./, false],
    [no(402, 'payment_replayed'), 'taken', /already used.*was taken.*refunds/, false],
    [Response.json({ error: { message: 'x', type: 'y', code: 'upstream_error' } }, { status: 502 }), 'taken', /answered 502.*was taken.*refunds/, false],
    [Response.json({ error: { message: 'x', type: 'y', code: 'model_overloaded' } }, { status: 429 }), 'void', /busy.*nothing was paid/, false],
    [new Response('<html>gateway timeout</html>', { status: 504 }), 'taken', /answered 504.*was taken.*never a second/, true],
    [price(), 'open', /did not accept the payment\. The payment may still/, true],
  ] as [Response, Fate, RegExp, boolean][]) {
    const s = stage([price(), reply], { fate })
    await fails(s.pay(URL_, ask), why, open)
    assert.deepEqual([s.seen.length, s.signed.length], [2, 1])
    s.one()
  }
})

test('one payer never serves a second request, not even two at once', async () => {
  const s = stage([price(), new Response('{}'), new Response('{}')])
  const [a, b] = await Promise.allSettled([s.pay(URL_, ask), s.pay(URL_, ask)])
  assert.deepEqual([a.status, b.status], ['fulfilled', 'rejected'])
  await fails(s.pay(URL_, { ...ask, body: '{"other":1}' }), /another request/, false)
  await fails(s.pay('https://offrouter.org/v1/embeddings', ask), /another request/, false)
  assert.deepEqual([s.seen.length, s.signed.length], [2, 1])
})

test('the USDG contract is checked before signing', async () => {
  const from = privateKeyToAccount(generatePrivateKey()).address, nonce = `0x${'01'.repeat(32)}` as Hex
  const chain = (...values: unknown[]) => usdgOn({ multicall: async () => values } as unknown as PublicClient)
  assert.equal(await chain(SEPARATOR, TYPEHASH, false, 10_000n, BigInt(NOW)).check(usdg, from, nonce), NOW)
  await fails(chain(SEPARATOR, TYPEHASH, false, 9_999n, BigInt(NOW)).check(usdg, from, nonce), /does not hold the \$0\.01 in USDG/, false)
  await fails(chain(TYPEHASH, TYPEHASH, false, 10_000n, BigInt(NOW)).check(usdg, from, nonce), /does not match/, false)
  await fails(chain(SEPARATOR, SEPARATOR, false, 10_000n, BigInt(NOW)).check(usdg, from, nonce), /does not match/, false)
  await fails(chain(SEPARATOR, TYPEHASH, true, 10_000n, BigInt(NOW)).check(usdg, from, nonce), /does not match/, false)
  await fails(chain(SEPARATOR, TYPEHASH, false, 10_000n, BigInt(NOW)).check({ ...usdg, extra: { name: 'USD Coin', version: '1' } }, from, nonce), /does not match/, false)
  await fails(usdgOn({ multicall: async () => { throw new Error('HTTP request failed') } } as unknown as PublicClient).check(usdg, from, nonce), /could not be checked/, false)
  const a: Authorization = { from, to: payTo, value: '10000', validAfter: '0', validBefore: String(NOW + 60), nonce }
  assert.deepEqual(await Promise.all([chain(true, BigInt(NOW)).fate(a), chain(false, BigInt(NOW + 59)).fate(a), chain(false, BigInt(NOW + 60)).fate(a)]), ['taken', 'open', 'void'])
})
