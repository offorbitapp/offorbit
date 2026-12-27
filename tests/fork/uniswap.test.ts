import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ADDR } from '../../src/chain/addresses.ts'
import { DEFAULT_SLIPPAGE, buildLadder, encodeV3Exit, encodeV3Ladder, encodeV4Exit, encodeV4Ladder, fitV4, matchAmount, snapRange } from '../../src/chain/ladder.ts'
import { loadEthUsd, loadPool, poolPrice } from '../../src/chain/pools.ts'
import { cashValueEth, hydrate, v3TokenIds } from '../../src/chain/positions.ts'
import { encodeSwap, quoteSwap } from '../../src/chain/swap.ts'
import { V3_POOL, V4_POOL, approve, client, eth, fund, later, me, rpc, send, usdg } from './kit.ts'

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
let snapshot: unknown

after(async () => { await rpc('evm_revert', [snapshot]) })
before(async () => {
  snapshot = await rpc('evm_snapshot', [])
  await fund()
  await approve(ADDR.usdg, ADDR.v3Positions)
  await approve(ADDR.usdg, ADDR.v3Router)
  await approve(ADDR.usdg, ADDR.v4Positions, true)
  await approve(ADDR.usdg, ADDR.universalRouter, true)
})

for (const [name, id] of [['v3', V3_POOL], ['v4', V4_POOL]] as const) {
  test(`${name}: ladder, read back, trade through it, collect, close`, async () => {
    let pool = await loadPool(client, id)
    const px = poolPrice(pool)
    const ref = await loadEthUsd(client)
    assert.ok(Math.abs(px / ref - 1) < 0.02, `price ${px} vs ${ref}`)

    const s = pool.key.tickSpacing
    const slip = DEFAULT_SLIPPAGE[pool.venue]
    const floor = pool.venue === 3 ? 95n : 80n
    const [lower, upper] = snapRange(pool.tick - Math.max(300, 6 * s), pool.tick + Math.max(300, 6 * s), s)
    const max0 = 10n ** 18n
    const max1 = matchAmount(pool, lower, upper, 10, 'core', max0, 0)
    assert.ok(max1 > 500_000_000n && max1 < 5_000_000_000n, `match ${max1}`)
    const eth0 = await eth()
    const usd0 = await usdg()
    let ladder = buildLadder({ pool, lower, upper, count: 10, shape: 'core', amount0: max0, amount1: max1 })
    if (pool.venue === 4) ladder = fitV4(pool, ladder, slip, max0, max1)
    const minted = ladder.steps.filter((x) => x.liquidity > 0n).length
    assert.ok(minted >= 9, `only ${minted} steps funded`)
    const enc = pool.venue === 3 ? encodeV3Ladder : encodeV4Ladder
    const manager = pool.venue === 3 ? ADDR.v3Positions : ADDR.v4Positions
    const r = await send(enc(pool, ladder, me, slip, await later(), manager))
    const spent0 = eth0 - (await eth()) - r.gasUsed * r.effectiveGasPrice
    const spent1 = usd0 - (await usdg())
    assert.ok(spent0 <= max0 && spent0 > (max0 * floor) / 100n, `eth spent ${spent0}`)
    assert.ok(spent1 <= max1 && spent1 > (max1 * floor) / 100n, `usdg spent ${spent1}`)
    assert.equal(await client.getBalance({ address: manager }), 0n, 'ETH left in the manager')

    const ids = r.logs
      .filter((l) => l.address.toLowerCase() === manager.toLowerCase() && l.topics[0] === TRANSFER)
      .map((l) => ({ venue: pool.venue as number, tokenId: BigInt(l.topics[3]!) }))
    if (pool.venue === 3) {
      const listed = await v3TokenIds(client, me)
      assert.ok(ids.every((i) => listed.includes(i.tokenId)), 'every minted id is listed for the owner')
    }
    assert.equal(ids.length, minted)
    let mine = await hydrate(client, ids, { fees: true, owner: me })
    assert.equal(mine.length, minted)
    const value = mine.reduce((a, p) => a + cashValueEth(p, ref), 0)
    const expected = Number(spent0) / 1e18 + Number(spent1) / 1e6 / ref
    assert.ok(Math.abs(value / expected - 1) < 0.01, `value ${value} vs ${expected}`)

    for (const zeroForOne of [true, false]) {
      pool = await loadPool(client, id)
      const amountIn = zeroForOne ? 3n * 10n ** 17n : 450_000_000n
      const { amountOut } = await quoteSwap(client, pool, zeroForOne, amountIn)
      const before = zeroForOne ? await usdg() : await eth()
      const rs = await send(encodeSwap(pool, zeroForOne, amountIn, (amountOut * 995n) / 1000n, me, await later()))
      const got = (zeroForOne ? await usdg() : (await eth()) + rs.gasUsed * rs.effectiveGasPrice) - before
      assert.ok(got === amountOut || Math.abs(Number(got - amountOut)) / Number(amountOut) < 1e-6, `got ${got}, quoted ${amountOut}`)
      await assert.rejects(send(encodeSwap(pool, zeroForOne, amountIn, amountOut * 2n, me, await later())), 'an impossible minimum must revert')
    }

    mine = await hydrate(client, ids, { fees: true, owner: me })
    pool = await loadPool(client, id)
    assert.ok(mine.some((p) => p.fees0 > 0n) && mine.some((p) => p.fees1 > 0n), 'swaps should have paid fees')
    const exit = pool.venue === 3 ? encodeV3Exit : encodeV4Exit
    const due1 = mine.reduce((a, p) => a + p.fees1, 0n)
    const u1 = await usdg()
    await send(exit(pool, mine, me, 'collect', 100, await later(), manager))
    assert.ok(Math.abs(Number((await usdg()) - u1 - due1)) <= mine.length, 'collected what was shown')

    mine = await hydrate(client, ids, { owner: me })
    const u2 = await usdg()
    const back1 = mine.reduce((a, p) => a + p.amount1, 0n)
    await send(exit(pool, mine, me, 'close', 100, await later(), manager))
    assert.ok(Math.abs(Number((await usdg()) - u2 - back1)) <= 2 * mine.length, 'principal came back')
    assert.equal((await hydrate(client, ids, { owner: me })).length, 0, 'NFTs burned')
  })
}
