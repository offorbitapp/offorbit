import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { askPaidPlan, planRequest } from '../../src/chain/planner.ts'
import { matchReceipt, readProof } from '../../src/chain/receipt.ts'
import { PayError } from '../../src/chain/x402.ts'

const spec = JSON.parse(readFileSync(new URL('./x402.fixture.json', import.meta.url), 'utf8')) as Record<'settled' | 'failed', string>
const body = JSON.stringify(planRequest('Chop for a week.', 'ETH / USDG', 1593.8))
const link = 'https://offrouter.org/v1/private/receipts/chatcmpl-1'
const paid = { 'X-OffRouter-Charge-USD': '0.000213', 'X-OffRouter-Receipt-URL': link, 'X-OffRouter-Forwarded': 'exact', 'PAYMENT-RESPONSE': spec.settled }
const proof = readProof(new Headers(paid), body)
const plan = { lower: -8, upper: 12, steps: 24, shape: 'core' }
const answer = (content: string) => (async () => Response.json({ choices: [{ message: { content } }] }, { headers: paid })) as unknown as typeof fetch

test('the charge, the receipt and the payment are read from the headers', () => {
  assert.deepEqual({ ...proof, sent: null }, { charge: '0.000213', receipt: link, forwarded: 'exact', changes: null, payment: '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef', sent: null })
  const changed = readProof(new Headers({ 'X-OffRouter-Forwarded': 'rewritten', 'X-OffRouter-Forwarded-Changes': 'max_tokens' }), body)
  assert.deepEqual([changed.forwarded, changed.changes, changed.charge, changed.receipt, changed.payment], ['rewritten', 'max_tokens', null, null, null])
})

test('headers that are not what they should be are left out', () => {
  const read = (h: Record<string, string>) => readProof(new Headers(h), body)
  for (const c of ['free', '-1', '1e3', '0.1<b>', '']) assert.equal(read({ 'X-OffRouter-Charge-USD': c }).charge, null)
  for (const u of ['https://offrouter.org.evil.example/r', 'http://offrouter.org/r', 'javascript:alert(1)', 'https://[']) assert.equal(read({ 'X-OffRouter-Receipt-URL': u }).receipt, null)
  assert.equal(read({ 'X-OffRouter-Receipt-URL': '/v1/private/receipts/chatcmpl-1' }).receipt, link)
  for (const p of [spec.failed, 'junk', '']) assert.equal(read({ 'PAYMENT-RESPONSE': p }).payment, null)
  assert.equal(read({ 'X-OffRouter-Forwarded': 'maybe' }).forwarded, null)
})

test('the receipt is compared with the bytes that were sent, and only when it can be', async () => {
  const doc = (hash: string, version = 'aci/1') => ({ api_version: version, event_log: [{ type: 'request.received', body_hash: hash }, { type: 'response.returned', body_hash: 'sha256:00' }] })
  const get = (json: unknown, status = 200) => (async () => Response.json(json, { status })) as unknown as typeof fetch
  const right = `sha256:${proof.sent.slice(2)}`
  assert.equal(await matchReceipt(get(doc(right)), proof), 'same')
  assert.equal(await matchReceipt(get({ receipt: doc(right) }), proof), 'same')
  assert.equal(await matchReceipt(get(doc(`sha256:${'0'.repeat(64)}`)), proof), 'different')
  for (const j of [{}, null, [], { event_log: [] }, doc(right, 'aci/2'), doc('md5:1'), { api_version: 'aci/1', event_log: [null] }]) assert.equal(await matchReceipt(get(j), proof), 'unknown')
  assert.equal(await matchReceipt(get(doc(right)), { ...proof, forwarded: 'rewritten' }), 'unknown')
  assert.equal(await matchReceipt(get(doc(right)), { ...proof, receipt: null }), 'unknown')
  await assert.rejects(matchReceipt(get({}, 404), proof), /404/)
})

test('a paid answer keeps its receipt even when the plan cannot be read', async () => {
  const good = await askPaidPlan(answer(JSON.stringify(plan)), 'Chop for a week.', 'ETH / USDG', 1593.8)
  assert.deepEqual(good, { plan, proof })
  for (const text of ['Sure! Here is your plan', '', JSON.stringify({ ...plan, steps: 400 })]) assert.deepEqual(await askPaidPlan(answer(text), 'Chop for a week.', 'ETH / USDG', 1593.8), { plan: null, proof })
  const broken = (async () => new Response('<html>', { headers: paid })) as unknown as typeof fetch
  assert.deepEqual(await askPaidPlan(broken, 'Chop for a week.', 'ETH / USDG', 1593.8), { plan: null, proof })
})

test('a payment that fails is reported as it is', async () => {
  const e = new PayError('Nothing was paid.', true)
  await assert.rejects(askPaidPlan((async () => { throw e }) as typeof fetch, 'x', 'ETH / USDG', 1), e)
})
