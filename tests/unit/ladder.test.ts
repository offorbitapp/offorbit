import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildLadder, cutSteps, fitV4, matchAmount, snapRange, splitByWeight, v4LadderCaps, weightAt, type PoolState, type Shape } from '../../src/chain/ladder.ts'
import { MAX_TICK, MIN_TICK, amountsFor, liquidityFor, priceAtTick, sqrtAtTick, tickAtPrice } from '../../src/chain/math.ts'
import { passPrice } from '../../src/chain/crews.ts'
import { ADDR, ZERO } from '../../src/chain/addresses.ts'

const pool = (tick: number, spacing: number): PoolState => ({
  id: '0x', venue: 3, tick, sqrtPriceX96: sqrtAtTick(tick) + 12345n,
  key: { currency0: ZERO, currency1: ADDR.usdg, fee: 3000, tickSpacing: spacing, hooks: ZERO },
})

test('tick math hits the constants in TickMath.sol', () => {
  assert.equal(sqrtAtTick(MIN_TICK), 4295128739n)
  assert.equal(sqrtAtTick(MAX_TICK), 1461446703485210103287273052203988822378723970342n)
  assert.equal(sqrtAtTick(0), 1n << 96n)
  for (const t of [-200000, -7, 1, 60, 195000]) assert.ok(Math.abs(tickAtPrice(priceAtTick(t, 18, 6), 18, 6) - t) < 1e-6)
})

test('a snapped range always contains the range asked for', () => {
  for (const s of [1, 10, 60, 200]) for (const [a, b] of [[-101, 77], [5, 6], [1234, -99], [600, 600]]) {
    const [lo, hi] = snapRange(a, b, s)
    assert.ok(lo <= Math.min(a, b) && hi >= Math.max(a, b) && hi > lo && lo % s === 0 && hi % s === 0)
  }
})

test('steps tile the range with no gap or overlap', () => {
  for (const n of [1, 3, 7, 40, 500]) {
    const cuts = cutSteps(-600, 1200, 60, n)
    assert.equal(cuts[0][0], -600)
    assert.equal(cuts.at(-1)![1], 1200)
    cuts.forEach((c, i) => { assert.ok(c[1] > c[0]); if (i) assert.equal(c[0], cuts[i - 1][1]) })
    assert.equal(cuts.length, Math.min(n, 30))
  }
})

test('splitting never creates or loses a wei', () => {
  for (const total of [0n, 1n, 999n, 10n ** 24n + 7n]) {
    const parts = splitByWeight(total, [1, 0.3333, 9.7, 4])
    assert.equal(parts.reduce((a, b) => a + b, 0n), total)
    assert.ok(parts.every((p) => p >= 0n))
  }
})

test('shapes put weight where their descriptions say', () => {
  assert.ok(weightAt('core', 0) > weightAt('core', 1))
  assert.ok(weightAt('rim', 1) > weightAt('rim', 0))
  assert.equal(weightAt('flat', 0), weightAt('flat', 1))
})

test('a ladder never asks for more than was typed', () => {
  for (const shape of ['flat', 'core', 'rim'] as Shape[]) for (const [spacing, tick] of [[1, 7], [10, -4321], [60, 197000], [200, -3]]) {
    const p = pool(tick, spacing)
    const [lower, upper] = snapRange(tick - 30 * spacing, tick + 25 * spacing, spacing)
    const a0 = 1234567890123456789n
    const a1 = 987654321n
    const l = buildLadder({ pool: p, lower, upper, count: 24, shape, amount0: a0, amount1: a1 })
    assert.ok(l.total0 <= a0 && l.total1 <= a1, `${shape} ${spacing}`)
    for (const s of l.steps) {
      if (s.side === 'above') assert.equal(s.amount1, 0n)
      if (s.side === 'below') assert.equal(s.amount0, 0n)
    }
    const fitted = fitV4(p, l, 50, a0, a1)
    const [c0, c1] = v4LadderCaps(p, fitted, 50)
    assert.ok(c0 <= a0 + 24n && c1 <= a1 + 24n, `caps ${shape} ${spacing}: ${c0} ${c1}`)
  }
})

test('one-sided funding drops only the steps it cannot pay for', () => {
  const p = pool(0, 60)
  const l = buildLadder({ pool: p, lower: -600, upper: 600, count: 20, shape: 'flat', amount0: 10n ** 18n, amount1: 0n })
  assert.ok(l.steps.filter((s) => s.side === 'above').every((s) => s.liquidity > 0n))
  assert.ok(l.steps.filter((s) => s.side !== 'above').every((s) => s.liquidity === 0n))
})

test('liquidity and amounts are inverse, rounding against the caller', () => {
  const a = sqrtAtTick(-600), b = sqrtAtTick(600), p = sqrtAtTick(33)
  const l = liquidityFor(p, a, b, 10n ** 18n, 10n ** 18n)
  const [x, y] = amountsFor(p, a, b, l, true)
  assert.ok(x <= 10n ** 18n + 1n && y <= 10n ** 18n + 1n)
})

test('pass price matches the loop in the contract tests', () => {
  for (const [s, n] of [[1n, 1n], [1n, 10n], [57n, 23n]]) {
    let sum = 0n
    for (let i = s; i < s + n; i++) sum += i * 10n ** 14n
    assert.equal(passPrice(s, n), sum)
  }
})

test('the step at the price hands on what it cannot use', () => {
  const p = pool(37, 60)
  for (const shape of ['flat', 'core', 'rim'] as Shape[]) {
    const a0 = 10n ** 18n
    const l = buildLadder({ pool: p, lower: -1200, upper: 1200, count: 40, shape, amount0: a0, amount1: a0 })
    assert.ok(l.total0 > (a0 * 999n) / 1000n && l.total1 > (a0 * 999n) / 1000n, `${shape} ${l.total0} ${l.total1}`)
    assert.ok(l.total0 <= a0 && l.total1 <= a0)
  }
})

test('a symmetric range funds the step at the price, even when its edge is the current tick', () => {
  for (const tick of [-202673, 0, 7, 201_111]) for (const drift of [1n, 10n ** 6n, 10n ** 9n]) for (const shape of ['flat', 'core', 'rim'] as Shape[]) {
    const p = { ...pool(tick, 1), sqrtPriceX96: sqrtAtTick(tick) + drift * (sqrtAtTick(tick) / 10n ** 14n) }
    const amount0 = 10n ** 18n
    const amount1 = matchAmount(p, tick - 488, tick + 488, 16, shape, amount0, 0)
    const l = buildLadder({ pool: p, lower: tick - 488, upper: tick + 488, count: 16, shape, amount0, amount1 })
    assert.equal(l.dropped, 0, `${shape} at ${tick}, drift ${drift}`)
    assert.ok(l.total0 <= amount0 && l.total1 <= amount1)
    assert.ok(l.total0 * 1000n >= amount0 * 995n && l.total1 * 1000n >= amount1 * 995n, 'uses nearly all of both')
  }
})
