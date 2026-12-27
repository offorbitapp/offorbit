import assert from 'node:assert/strict'
import test from 'node:test'
import { sqrtAtTick } from '../../src/chain/math.ts'
import { ponsPoolId, valueOf } from '../../src/chain/pons.ts'
import { ZERO } from '../../src/chain/addresses.ts'

const HOOK = '0xB496109611aAFb4F4B3792fff19F7bc80e5D65Cc'
const SUPPLY = 10n ** 27n

test('the pool id matches the live SLIPPY pool on Robinhood Chain', () => {
  assert.equal(ponsPoolId('0x8C4ce3AA253F293d1F2d70b2d36e85E9cBD75A51', ZERO, 0, 200, HOOK), '0xcdcd7dcf7517eb4b7bb5aad1729408915139362e9cd268790cf2fe1159a5fe07')
})

test('an untouched pool opens at 1.689 ETH and holds no ETH', () => {
  const v = valueOf(sqrtAtTick(202_000), 10n ** 23n, 202_000, 200, SUPPLY)
  assert.ok(Math.abs(v.cap - 1.689) < 0.001, String(v.cap))
  assert.equal(v.holds, 0n)
})

test('buying raises the value and leaves ETH in the position', () => {
  const v = valueOf(sqrtAtTick(200_000), 10n ** 23n, 202_000, 200, SUPPLY)
  assert.ok(v.cap > 1.689 * 1.2 && v.cap < 1.689 * 1.23, String(v.cap))
  assert.ok(v.holds > 0n)
})
