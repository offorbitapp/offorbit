import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ADDR, ZERO } from '../../src/chain/addresses.ts'
import { buildLadder, type PoolState } from '../../src/chain/ladder.ts'
import { priceAtTick, sqrtAtTick } from '../../src/chain/math.ts'
import { askPlan, planRange, planRequest, readPlan } from '../../src/chain/planner.ts'

const good = { lower: -8, upper: 12, steps: 24, shape: 'core' }
const pool: PoolState = {
  id: '0x', venue: 3, tick: -202600, sqrtPriceX96: sqrtAtTick(-202600) + 12345n,
  key: { currency0: ZERO, currency1: ADDR.usdg, fee: 500, tickSpacing: 10, hooks: ZERO },
}

test('a well formed plan is read as it is', () => assert.deepEqual(readPlan(JSON.stringify(good)), good))

test('anything unexpected from the model is refused', () => {
  const bad = [
    { lower: 2 }, { lower: 0 }, { lower: -100 }, { lower: '-8' }, { lower: null }, { upper: -1 }, { upper: 9000 },
    { steps: 0 }, { steps: 41 }, { steps: 2.5 }, { steps: '24' }, { shape: 'pyramid' }, { shape: undefined },
  ]
  for (const b of bad) assert.equal(readPlan(JSON.stringify({ ...good, ...b })), null, JSON.stringify(b))
  for (const t of ['', 'null', '[]', 'Sure! Here is your plan', '{"lower": -8', '```json\n{}\n```']) assert.equal(readPlan(t), null, t)
})

test('extra fields from the model never reach the plan', () => {
  const p = readPlan(JSON.stringify({ ...good, recipient: '0xbad', amount: '1e18' }))
  assert.deepEqual(Object.keys(p!).sort(), ['lower', 'shape', 'steps', 'upper'])
})

test('the range covers the percentages asked for, whichever way the price is shown', () => {
  const now = priceAtTick(pool.tick, 18, 6)
  const [lo, hi] = planRange(readPlan(JSON.stringify(good))!, pool, false)
  assert.ok(priceAtTick(lo, 18, 6) <= now * 0.92 && priceAtTick(lo, 18, 6) > now * 0.918)
  assert.ok(priceAtTick(hi, 18, 6) >= now * 1.12 && priceAtTick(hi, 18, 6) < now * 1.122)
  const [a, b] = planRange(readPlan(JSON.stringify(good))!, pool, true)
  assert.ok(1 / priceAtTick(b, 18, 6) <= 0.92 / now && 1 / priceAtTick(a, 18, 6) >= 1.12 / now)
  assert.ok([lo, hi, a, b].every((t) => t % 10 === 0) && a < pool.tick && b > pool.tick)
})

test('a plan becomes a funded ladder through the same code the sliders use', () => {
  const plan = readPlan(JSON.stringify(good))!
  const [lower, upper] = planRange(plan, pool, false)
  const l = buildLadder({ pool, lower, upper, count: plan.steps, shape: plan.shape, amount0: 10n ** 17n, amount1: 160n * 10n ** 6n })
  assert.equal(l.steps.length, 24)
  assert.equal(l.dropped, 0)
  assert.ok(l.total0 <= 10n ** 17n && l.total1 <= 160n * 10n ** 6n)
})

test('the request asks for no tool calls and names no wallet', async () => {
  const r = planRequest('Chop for a week.', 'ETH / USDG', 1593.8)
  assert.ok(!('tools' in r) && r.max_tokens >= 512)
  let sent = ''
  const pay = (async (_: string, init: RequestInit) => { sent = String(init.body); return Response.json({ choices: [{ message: { content: JSON.stringify(good) } }] }) }) as typeof fetch
  assert.deepEqual(await askPlan(pay, 'Chop for a week.', 'ETH / USDG', 1593.8), good)
  assert.ok(!/0x[0-9a-f]{40}/i.test(sent))
  await assert.rejects(askPlan((async () => new Response('', { status: 402 })) as typeof fetch, '', '', 1), /402/)
})
