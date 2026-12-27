// Signs Pons launches now and sends them once the coin pictures are online.
//
//   node --experimental-strip-types scripts/pons-sign.mjs --coins SLIPPY,RUGCOP --usd 0.1
//
// The wallet password is asked once. Each transaction launches one coin on Pons and makes the small opening
// buy in the same transaction. After signing, the key is dropped: only the signed transactions remain, and
// nobody can change what they do. They go out in order, each one as soon as its picture is online.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPublicClient, encodeAbiParameters, encodeFunctionData, formatEther, http, keccak256, parseAbi, parseEther } from 'viem'
import { COINS, imageOf, noteOf } from '../src/data/coins.ts'
import { OWNER as from, unlock } from './owner.mjs'

const args = process.argv.slice(2)
const value = (name) => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : args[i + 1] }
const root = new URL('..', import.meta.url).pathname.replaceAll('%20', ' ')
const RPC = process.env.RH_RPC ?? 'https://robinhood.drpc.org'
const book = join(root, 'scripts/coins', process.env.BOOK ?? 'pons.json')
const factory = '0x134216dE473810945cD63d6c874e7a5c42E64ced'
const ETH = '0x0000000000000000000000000000000000000000'
const chain = createPublicClient({ transport: http(RPC, { retryCount: 6 }) })
const abi = parseAbi([
  'struct Socials { string twitter; string telegram; string discord; string website; string farcaster; }',
  'struct TokenParams { string name; string symbol; string logo; string description; Socials socials; address creatorFeeRecipient; uint16 creatorTaxBps; bool buybackEnabled; bytes32 expectedEconomics; bytes32 salt; }',
  'function launchTokenInstant(TokenParams params, uint256 launchConfigId, address pairToken, uint256 devBuyQuote, uint256 minDevBuyOut) payable returns (address token, uint256 positionId)',
  'function previewLaunchEconomics(uint256 launchConfigId, address pairToken) view returns (bytes32)',
  'function launchFee() view returns (uint256)',
])
const nap = (s) => new Promise((r) => setTimeout(r, s * 1000))
const say = (...x) => console.log(' ', ...x)

const known = existsSync(book) ? JSON.parse(readFileSync(book, 'utf8')) : {}
const born = async (token) => ((await chain.getCode({ address: token })) ?? '0x') !== '0x'

const coins = value('coins') === 'all' ? COINS : value('coins').split(',').map((s) => {
  const c = COINS.find((x) => x.symbol === s.trim().toUpperCase())
  if (!c) throw new Error(`${s} is not in src/data/coins.ts`)
  return c
})
const eth = process.env.ETH_USD ?? (await (await fetch('https://offorbit.app/api/markets')).json()).markets.find((m) => m.base.symbol === 'ETH' && m.quote.symbol === 'USDG').priceUsd
const buy = parseEther((Number(value('usd')) / Number(eth)).toFixed(9))
const [chainId, balance, gasPrice, fee, terms, nonce] = await Promise.all([
  chain.getChainId(), chain.getBalance({ address: from }), chain.getGasPrice(), chain.readContract({ address: factory, abi, functionName: 'launchFee' }),
  chain.readContract({ address: factory, abi, functionName: 'previewLaunchEconomics', args: [0n, ETH] }), chain.getTransactionCount({ address: from }),
])
if (chainId !== 4663) throw new Error('wrong chain')
const each = fee + buy
const argsOf = (c) => [{
  name: c.name, symbol: c.symbol, logo: imageOf(c), description: noteOf(c),
  socials: { twitter: '', telegram: '', discord: '', website: 'https://offorbit.app', farcaster: '' },
  creatorFeeRecipient: from, creatorTaxBps: 0, buybackEnabled: false, expectedEconomics: terms,
  salt: keccak256(encodeAbiParameters([{ type: 'string' }, { type: 'string' }], ['offorbit', c.symbol])),
}, 0n, ETH, buy, 0n]

// Ask the chain what each launch would do. This also gives the address the coin will get.
const call = (c) => ({ address: factory, abi, functionName: 'launchTokenInstant', args: argsOf(c), value: each, account: from })
const ready = (await Promise.all(coins.map(async (c) => {
  if (known[c.symbol] && await born(known[c.symbol])) return
  const [{ result }, gas] = await Promise.all([chain.simulateContract(call(c)), chain.estimateContractGas(call(c))])
  return { c, token: result[0], gas }
}))).filter(Boolean)
if (!ready.length) { say('Semua koin itu sudah terbit.'); process.exit() }
const gas = ready.reduce((m, x) => (x.gas > m ? x.gas : m), 0n)
const limit = (gas * 14n) / 10n
const top = gasPrice * 2n
const fits = Number((balance - limit * top) / (each + (gas * gasPrice * 11n) / 10n))
const batch = ready.slice(0, Math.max(0, fits))
if (!batch.length) throw new Error(`Saldo ${formatEther(balance)} ETH tidak cukup untuk satu koin`)

console.log('\n  OFFORBIT: launch koin meme di Pons (ponsfamily.com)\n')
say(`Wallet      ${from}`)
say(`Saldo       ${formatEther(balance)} ETH`)
say(`Koin        ${batch.length}${batch.length < ready.length ? ` dari ${ready.length} (sebatas saldo)` : ''}: ${batch.map((x) => x.c.symbol).join(', ')}`)
say(`Per koin    ${formatEther(fee)} ETH biaya Pons + ${formatEther(buy)} ETH dev buy ($${value('usd')}) + gas sekitar ${Number(formatEther(gas * gasPrice)).toFixed(6)} ETH`)
say(`Total       sekitar ${Number(formatEther((each + gas * gasPrice) * BigInt(batch.length))).toFixed(5)} ETH`)
say('Ini memakai ETH asli dan tidak bisa dibatalkan setelah terkirim. Ctrl+C untuk batal.\n')
if (args.includes('--check')) process.exit()

let account = await unlock()

const signed = []
for (const [i, x] of batch.entries()) signed.push({ ...x, raw: await account.signTransaction({
  chainId, type: 'eip1559', nonce: nonce + i, to: factory, value: each, gas: limit, maxFeePerGas: top, maxPriorityFeePerGas: 0n,
  data: encodeFunctionData({ abi, functionName: 'launchTokenInstant', args: argsOf(x.c) }),
}) })
account = undefined
console.log(`\n  SUDAH DITANDATANGANI: ${signed.length} koin. Kamu boleh pergi.`)
say('Biarkan laptop menyala dan tab ini terbuka. Tiap koin terkirim otomatis begitu gambarnya online.\n')

const online = async (c) => {
  try {
    const r = await fetch(imageOf(c), { method: 'HEAD', signal: AbortSignal.timeout(15000) })
    return r.ok && r.headers.get('content-type')?.startsWith('image/')
  } catch { return false }
}
let ok = 0
for (const x of signed) {
  if (!process.env.NO_PICTURES && !await online(x.c)) {
    say(`${x.c.symbol.padEnd(11)} menunggu gambarnya online`)
    do await nap(10); while (!await online(x.c))
  }
  try {
    const hash = await chain.sendRawTransaction({ serializedTransaction: x.raw })
    const r = await chain.waitForTransactionReceipt({ hash, timeout: 120_000 })
    if (r.status !== 'success') { say(`${x.c.symbol.padEnd(11)} GAGAL ${hash}`); continue }
    known[x.c.symbol] = x.token
    writeFileSync(book, `${JSON.stringify(known, null, 2)}\n`)
    ok++
    say(`${x.c.symbol.padEnd(11)} terbit  ${x.token}  tx ${hash}`)
  } catch (e) { say(`${x.c.symbol} berhenti: ${e.shortMessage ?? e.message}`); break }
}
console.log(`\n  Selesai: ${ok} dari ${signed.length} koin terbit. Sisa saldo ${formatEther(await chain.getBalance({ address: from }))} ETH.\n`)
