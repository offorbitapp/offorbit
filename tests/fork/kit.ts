import assert from 'node:assert/strict'
import { createWalletClient, http, maxUint160, parseAbi, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { erc20Abi, permit2Abi } from '../../src/chain/abis.ts'
import { ADDR, ZERO } from '../../src/chain/addresses.ts'
import { makeClient, robinhood } from '../../src/chain/client.ts'
import type { TxRequest } from '../../src/chain/ladder.ts'
import { poolIdOf } from '../../src/chain/positions.ts'

export const URL_ = process.env.FORK_RPC ?? 'http://127.0.0.1:8546'
export const client = makeClient(URL_)
// A throwaway key per run. Anvil's published dev accounts carry EIP-7702 sweeper code on the real
// chain, and a fork inherits it: any ETH sent to them disappears.
export const account = privateKeyToAccount(generatePrivateKey())
export const me = account.address
export const wallet = createWalletClient({ account, chain: robinhood, transport: http(URL_) })
export const rpc = (method: string, params: unknown[]) => client.request({ method, params } as never)

export async function send(tx: TxRequest) {
  await client.call({ account: me, ...tx })
  const hash = await wallet.sendTransaction({ ...tx, gas: 28_000_000n })
  const r = await client.waitForTransactionReceipt({ hash })
  assert.equal(r.status, 'success')
  return r
}

export async function fund() {
  await rpc('anvil_setBalance', [me, '0x3635c9adc5dea00000'])
  // Borrow USDG from the v4 pool manager's balance on the fork.
  const whale = ADDR.v4PoolManager
  await rpc('anvil_setBalance', [whale, '0x3635c9adc5dea00000'])
  await rpc('anvil_impersonateAccount', [whale])
  const w = createWalletClient({ account: whale, chain: robinhood, transport: http(URL_) })
  const hash = await w.writeContract({
    address: ADDR.usdg, abi: parseAbi(['function transfer(address,uint256) returns (bool)']), functionName: 'transfer', args: [me, 50_000_000_000n],
  })
  assert.equal((await client.waitForTransactionReceipt({ hash })).status, 'success')
}

export const usdg = () => client.readContract({ address: ADDR.usdg, abi: erc20Abi, functionName: 'balanceOf', args: [me] })
export const eth = () => client.getBalance({ address: me })

export async function approve(token: Address, spender: Address, viaPermit2 = false) {
  const target = viaPermit2 ? ADDR.permit2 : spender
  const h = await wallet.writeContract({ address: token, abi: erc20Abi, functionName: 'approve', args: [target, 2n ** 255n] })
  await client.waitForTransactionReceipt({ hash: h })
  if (viaPermit2) {
    const h2 = await wallet.writeContract({ address: ADDR.permit2, abi: permit2Abi, functionName: 'approve', args: [token, spender, maxUint160, 2 ** 47] })
    await client.waitForTransactionReceipt({ hash: h2 })
  }
}

export const later = async () => (await client.getBlock()).timestamp + 1200n
export const V3_POOL: Hex = ADDR.ethUsdPool
/** Native ETH / USDG, 0.01%, no hooks. */
export const V4_POOL: Hex = poolIdOf({ currency0: ZERO, currency1: ADDR.usdg, fee: 100, tickSpacing: 1, hooks: ZERO })
