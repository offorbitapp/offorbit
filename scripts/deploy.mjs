// Deploys OFFORBIT's two contracts and writes their addresses into src/chain/deployments.ts.
//
//   node scripts/deploy.mjs            simulate against mainnet, send nothing
//   node scripts/deploy.mjs --send     deploy for real, from the encrypted deployer keystore
//   node scripts/deploy.mjs --fork     deploy to a local anvil fork for development
//
// Add --owner to use the wallet saved with `cast wallet import offorbit-owner --interactive`. Foundry then
// asks for its password in the terminal, and nothing here reads or stores it.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname.replaceAll('%20', ' ')
const args = new Set(process.argv.slice(2))
const fork = args.has('--fork')
const send = args.has('--send')
const RPC = fork ? (process.env.FORK_RPC ?? 'http://127.0.0.1:8546') : (process.env.RH_RPC ?? 'https://robinhood.drpc.org')
const owner = args.has('--owner')
const KEYSTORE = process.env.DEPLOYER_KEYSTORE ?? join(homedir(), `.foundry/keystores/${owner ? 'offorbit-owner' : 'offorbit-deployer'}`)
const PASSWORD = process.env.DEPLOYER_PASSWORD_FILE ?? join(homedir(), '.foundry/offorbit/deployer.pass')
const FILE = join(root, 'src/chain/deployments.ts')

const run = (cmd, a) => execFileSync(cmd, a, { cwd: join(root, 'contracts'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
if (!existsSync(KEYSTORE)) throw new Error(`no keystore at ${KEYSTORE}`)
// With a password file nothing is asked. Without one, Foundry prompts on the terminal itself.
const unlock = owner ? ['--keystore', KEYSTORE] : ['--keystore', KEYSTORE, '--password-file', PASSWORD]
const ask = (cmd, a) => execFileSync(cmd, a, { cwd: join(root, 'contracts'), encoding: 'utf8', stdio: [owner ? 'inherit' : 'ignore', 'pipe', owner ? 'inherit' : 'pipe'] }).trim()
if (owner) console.log(send ? 'Wallet password, asked twice: to read the address, then to sign.' : 'Wallet password, to read the address.')
const from = ask('cast', ['wallet', 'address', ...unlock]).match(/0x[0-9a-fA-F]{40}/)[0]
if (send && /address: '0x/.test(readFileSync(FILE, 'utf8'))) {
  throw new Error('deployments.ts already names contracts. Deploying again would orphan every crew in them.')
}
if (fork) run('cast', ['rpc', '--rpc-url', RPC, 'anvil_setBalance', from, '0xde0b6b3a7640000'])

const balance = BigInt(run('cast', ['balance', from, '--rpc-url', RPC]))
console.log(`deployer ${from}\nbalance  ${Number(balance) / 1e18} ETH\nrpc      ${RPC}`)
if (send && balance === 0n) throw new Error('the deployer has no ETH on Robinhood Chain yet')

const flags = ['script', 'script/Deploy.s.sol:Deploy', '--rpc-url', RPC, '--sender', from]
if (send || fork) flags.push('--broadcast', '--slow', ...unlock)
const out = (send ? ask : run)('forge', flags)
const pick = (k) => out.match(new RegExp(`${k} (0x[0-9a-fA-F]{40})`))?.[1]
const crews = pick('CREWS')
const launch = pick('LAUNCH')
if (!crews || !launch) throw new Error(`could not read addresses from forge:\n${out}`)
console.log(out.match(/Estimated.*$/gm)?.join('\n') ?? '')
if (!send && !fork) {
  console.log('Simulation passed. Nothing was sent.')
} else {
  for (const a of [crews, launch]) if (run('cast', ['code', a, '--rpc-url', RPC]).length < 100) throw new Error(`no code at ${a}`)
  // The block each contract was really created in, from forge's own receipts.
  const { receipts } = JSON.parse(readFileSync(join(root, 'contracts/broadcast/Deploy.s.sol/4663/run-latest.json'), 'utf8'))
  const born = (a) => Number(receipts.find((r) => r.contractAddress?.toLowerCase() === a.toLowerCase()).blockNumber)
  const target = fork ? join(root, 'src/chain/deployments.fork.json') : FILE
  const body = { crews: { address: crews, block: born(crews) }, launch: { address: launch, block: born(launch) } }
  writeFileSync(
    target,
    fork
      ? JSON.stringify(body, null, 2)
      : readFileSync(FILE, 'utf8')
          .replace(/crews: \{ address: .*?\}/, `crews: { address: '${crews}', block: ${born(crews)} }`)
          .replace(/launch: \{ address: .*?\}/, `launch: { address: '${launch}', block: ${born(launch)} }`),
  )
  console.log(`crews   ${crews}\nlaunch  ${launch}\nwrote   ${target}`)
}
