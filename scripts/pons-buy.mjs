// Buys every coin OFFORBIT launched on Pons, the same amount of each, all in one transaction.
//
//   node --experimental-strip-types scripts/pons-buy.mjs --usd 0.3 [--check]
//
// Each buy is written to scripts/coins/pons-buys.json the moment it is sent, and a coin in that file is
// skipped, so running this again only picks up coins launched since.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPublicClient, encodeAbiParameters, encodeFunctionData, encodePacked, erc20Abi, formatEther, http, parseAbi, parseAbiParameters, parseEther } from 'viem'
import { ADDR } from '../src/chain/addresses.ts'
import { OWNER, unlock } from './owner.mjs'

const args = process.argv.slice(2)
const usd = Number(args[args.indexOf('--usd') + 1])
if (!(usd > 0 && usd <= 1)) throw new Error('--usd harus antara 0 dan 1')
const root = decodeURIComponent(new URL('..', import.meta.url).pathname)
const read = (name) => { const f = join(root, 'scripts/coins', name); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {} }
const BUYS = process.env.BUYS ?? 'pons-buys.json'
const done = read(BUYS)
const save = () => writeFileSync(join(root, 'scripts/coins', BUYS), `${JSON.stringify(done, null, 2)}\n`)
const ETH = '0x0000000000000000000000000000000000000000'
const HOOK = '0xB496109611aAFb4F4B3792fff19F7bc80e5D65Cc'
const chain = createPublicClient({ transport: http(process.env.RH_RPC ?? 'https://robinhood.drpc.org', { retryCount: 6 }) })
const say = (...x) => console.log(' ', ...x)

const quoter = parseAbi([
  'struct Key { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Quote { Key poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }',
  'function quoteExactInputSingle(Quote params) returns (uint256 amountOut, uint256 gasEstimate)',
])
const router = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable'])
const swap = parseAbiParameters('((address, address, uint24, int24, address) key, bool zeroForOne, uint128 amountIn, uint128 minOut, bytes hookData)')
const pay = parseAbiParameters('address, uint256')

const price = async () => (await (await fetch('https://offorbit.app/api/markets')).json()).markets.find((m) => m.base.symbol === 'ETH' && m.quote.symbol === 'USDG').priceUsd
const each = parseEther((usd / Number(process.env.ETH_USD ?? await price())).toFixed(9))
const held = (token) => chain.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [OWNER] })
const todo = Object.entries({ ...read('pons.json'), ...read('pons-api.json') }).filter(([symbol]) => !done[symbol]).map(([symbol, token]) => ({ symbol, token }))
if (!todo.length) { say('Semua koin itu sudah dibeli.'); process.exit() }

async function build() {
  // Ask each pool what it gives now, and refuse to take less than 95% of that.
  const orders = await Promise.all(todo.map(async (c) => {
    const poolKey = { currency0: ETH, currency1: c.token, fee: 0, tickSpacing: 200, hooks: HOOK }
    const { result } = await chain.simulateContract({ address: ADDR.v4Quoter, abi: quoter, functionName: 'quoteExactInputSingle', args: [{ poolKey, zeroForOne: true, exactAmount: each, hookData: '0x' }] })
    return { ...c, min: (result[0] * 95n) / 100n }
  }))
  // One V4_SWAP (0x10) per coin: swap exact in (06), pay the ETH (0c), take the coins (0f).
  const inputs = orders.map((o) => encodeAbiParameters(parseAbiParameters('bytes, bytes[]'), [encodePacked(['uint8', 'uint8', 'uint8'], [0x06, 0x0c, 0x0f]), [
    encodeAbiParameters(swap, [{ key: [ETH, o.token, 0, 200, HOOK], zeroForOne: true, amountIn: each, minOut: o.min, hookData: '0x' }]),
    encodeAbiParameters(pay, [ETH, each]),
    encodeAbiParameters(pay, [o.token, o.min]),
  ]]))
  const { timestamp } = await chain.getBlock()
  const tx = {
    to: ADDR.universalRouter, value: each * BigInt(orders.length),
    data: encodeFunctionData({ abi: router, functionName: 'execute', args: [`0x${'10'.repeat(orders.length)}`, inputs, timestamp + 300n] }),
  }
  const [chainId, gasPrice, nonce, gas] = await Promise.all([
    chain.getChainId(), chain.getGasPrice(), chain.getTransactionCount({ address: OWNER }),
    // Tried with a full wallet, so a short balance gives the amount to add instead of a failed estimate.
    chain.estimateGas({ ...tx, account: OWNER, stateOverride: [{ address: OWNER, balance: parseEther('1') }] }),
  ])
  if (chainId !== 4663) throw new Error('wrong chain')
  const [limit, top] = [(gas * 13n) / 10n, gasPrice * 2n]
  return { need: tx.value + limit * top, cost: gas * gasPrice, tx: { ...tx, chainId, type: 'eip1559', nonce, gas: limit, maxFeePerGas: top, maxPriorityFeePerGas: 0n } }
}

const plan = await build()
let balance = await chain.getBalance({ address: OWNER })
console.log('\n  OFFORBIT: beli semua koin meme di Pons\n')
say(`Wallet      ${OWNER}`)
say(`Saldo       ${formatEther(balance)} ETH`)
say(`Koin        ${todo.length}: ${todo.map((o) => o.symbol).join(', ')}`)
say(`Per koin    ${formatEther(each)} ETH ($${usd})`)
say(`Total       ${formatEther(plan.tx.value)} ETH ($${(usd * todo.length).toFixed(2)}) + gas sekitar ${Number(formatEther(plan.cost)).toFixed(6)} ETH, dalam satu transaksi`)
if (balance < plan.need) say(`Kurang      ${(Number(formatEther(plan.need - balance)) + 0.00005).toFixed(5)} ETH. Kirim ke wallet di atas lewat jaringan Robinhood Chain.`)
if (args.includes('--check')) process.exit()
if (balance < plan.need) {
  say('\n  Menunggu saldo masuk. Biarkan tab ini terbuka, atau Ctrl+C untuk batal.')
  while (balance < plan.need) { await new Promise((r) => setTimeout(r, 10_000)); balance = await chain.getBalance({ address: OWNER }).catch(() => balance) }
  say(`Saldo cukup: ${formatEther(balance)} ETH`)
}
say('Ini memakai ETH asli dan tidak bisa dibatalkan setelah terkirim. Ctrl+C untuk batal.\n')

const account = await unlock()
const { tx, need } = await build() // fresh prices, because the password may come much later
if ((await chain.getBalance({ address: OWNER })) < need) throw new Error('saldo tidak cukup lagi, jalankan ulang')
const hash = await chain.sendRawTransaction({ serializedTransaction: await account.signTransaction(tx) })
for (const o of todo) done[o.symbol] = hash
save()
say(`Terkirim    ${hash}`)
const { status } = await chain.waitForTransactionReceipt({ hash, timeout: 120_000 })
if (status !== 'success') { for (const o of todo) delete done[o.symbol]; save(); throw new Error('transaksi gagal, tidak ada koin yang terbeli') }
for (const o of todo) say(`${o.symbol.padEnd(11)} ${Number((await held(o.token)) / 10n ** 18n).toLocaleString('id-ID')} koin`)
console.log(`\n  Selesai. Sisa saldo ${formatEther(await chain.getBalance({ address: OWNER }))} ETH.\n`)
