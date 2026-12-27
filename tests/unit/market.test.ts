import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { trailOf } from '../../api/_lib/trail.ts'
import { decodeSwap, swapFilter } from '../../api/_lib/swaps.ts'
import { readSwap, type Swap } from '../../src/chain/tape.ts'
import type { Pool } from '../../src/chain/pools.ts'
import { treemap } from '../../src/ui/treemap.ts'

const real: Record<'v3' | 'v4', Swap[]> = JSON.parse(readFileSync(new URL('./swaps.fixture.json', import.meta.url), 'utf8'))
const pool = (flipped: boolean) => ({ flipped, token0: { decimals: 18 }, token1: { decimals: 18 } }) as unknown as Pool

for (const [name, swaps] of Object.entries(real)) {
  test(`${name}: on real swaps, buys push the price up and sells push it down`, () => {
    for (const flipped of [false, true]) {
      let moved = 0
      // Newest first: each swap starts from the price the one before it left.
      for (let i = 0; i + 1 < swaps.length; i++) {
        const [now, before] = [readSwap(pool(flipped), swaps[i]), readSwap(pool(flipped), swaps[i + 1])]
        if (!now || !before || now.after === before.after) continue
        assert.equal(now.after > before.after, now.buy, `${name} swap ${i} flipped=${flipped}`)
        moved++
      }
      assert.ok(moved > 5, `only ${moved} swaps moved the price`)
    }
  })
}

test('a v3 log keeps its signs, a v4 log is turned to the pool’s side', () => {
  const w = (x: bigint) => BigInt.asUintN(256, x).toString(16).padStart(64, '0')
  const log = { blockNumber: '0x10', blockTimestamp: '0x64', transactionHash: '0xab', logIndex: '0x2', data: `0x${w(-5n)}${w(7n)}${w(99n)}` }
  const v3 = decodeSwap(`0x${'1'.repeat(40)}`, log, () => 0)
  const v4 = decodeSwap(`0x${'1'.repeat(64)}`, { ...log, blockTimestamp: undefined }, (b) => b * 10)
  assert.deepEqual([v3.d0, v3.d1, v3.sqrt, v3.time, v3.log], ['-5', '7', '99', 100, 2])
  assert.deepEqual([v4.d0, v4.d1, v4.sqrt, v4.time], ['5', '-7', '99', 160])
  assert.equal(swapFilter(`0x${'1'.repeat(64)}`).topics.length, 2)
})

test('the trail turns percentage changes back into past prices', () => {
  const t = trailOf({ h24: '100', h1: '-50', m5: '0' })
  const at = (h: number) => t.find(([x]) => Math.abs(x - h) < 1e-9)?.[1]
  assert.equal(at(24), 0.5)
  assert.equal(at(1), 2)
  assert.equal(at(5 / 60), 1)
})

test('treemap fills the box exactly, in proportion, without overlap', () => {
  const values = [60, 60, 40, 30, 20, 10, 7, 3, 1, 0]
  const tiles = treemap(values, (v) => v, 600, 400)
  assert.equal(tiles.length, 9)
  const total = values.reduce((a, b) => a + b, 0)
  for (const t of tiles) {
    assert.ok(Math.abs(t.w * t.h - (t.item / total) * 240_000) < 1e-6)
    assert.ok(t.x >= -1e-9 && t.y >= -1e-9 && t.x + t.w <= 600 + 1e-6 && t.y + t.h <= 400 + 1e-6)
  }
  for (const a of tiles) for (const b of tiles) if (a !== b) assert.ok(a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6)
  assert.deepEqual(treemap([0], (v) => v, 10, 10), [])
})
