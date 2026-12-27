import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ADDR, ZERO } from '../../src/chain/addresses.ts'
import { makeClient } from '../../src/chain/client.ts'
import { baseOf, loadDepth, loadPool } from '../../src/chain/pools.ts'
import { poolIdOf } from '../../src/chain/positions.ts'

// Read-only checks against the live chain. No fork, no keys.
const liveChain = makeClient(process.env.RH_RPC ?? 'https://robinhood.drpc.org')
const V4_POOL = poolIdOf({ currency0: ZERO, currency1: ADDR.usdg, fee: 100, tickSpacing: 1, hooks: ZERO })
const NVDA_POOL = '0x62ab521f71431f78ac374cdbadc6cda3c8916b6c'

for (const [name, id] of [['v3', ADDR.ethUsdPool], ['v4', V4_POOL]] as const) {
  test(`${name}: depth is read from the pool's own ticks`, async () => {
    const pool = await loadPool(liveChain, id)
    const d = await loadDepth(liveChain, pool, 1500, 60)
    assert.equal(d.length, 60)
    assert.ok(d.filter((b) => b.value > 0).length > 20, 'expected resting liquidity near the price')
  })
}

test('a stock pool is recognised by its beacon, and a fake pool is refused', async () => {
  const nvda = await loadPool(liveChain, NVDA_POOL)
  assert.ok(baseOf(nvda).equity && baseOf(nvda).symbol === 'NVDA')
  await assert.rejects(loadPool(liveChain, ADDR.usdg), /not a Uniswap v3 pool/)
})

test('a v4 pool with a hook contract is refused', async () => {
  await assert.rejects(loadPool(liveChain, '0xa791e5169faf703c0b63fd9552c33ec1128a773a00f5dc33a640da62a022cd35'), /custom hook/)
})
