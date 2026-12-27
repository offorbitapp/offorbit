// Opens the 30 starter crews in contracts/script/OpenCrews.s.sol. Each is founded and left, so it waits for a captain.
//
//   node scripts/open-crews.mjs          simulate against mainnet, send nothing
//   node scripts/open-crews.mjs --send   sign and send from the `offorbit-owner` keystore
//   node scripts/open-crews.mjs --fork   run on a local anvil fork
//
// Foundry asks for the wallet password in the terminal. Nothing here reads or stores it.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname.replaceAll('%20', ' ')
const args = new Set(process.argv.slice(2))
const fork = args.has('--fork')
const send = args.has('--send')
const RPC = fork ? (process.env.FORK_RPC ?? 'http://127.0.0.1:8546') : (process.env.RH_RPC ?? 'https://robinhood.drpc.org')
const file = readFileSync(join(root, 'src/chain/deployments.ts'), 'utf8')
const crews = file.match(/crews: \{ address: '(0x[0-9a-fA-F]{40})'/)?.[1]
if (!crews) throw new Error('the crews contract is not deployed')

const cwd = join(root, 'contracts')
const keystore = ['--keystore', process.env.OWNER_KEYSTORE ?? join(homedir(), '.foundry/keystores/offorbit-owner')]
const read = (cmd, a) => execFileSync(cmd, a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const count = () => Number(read('cast', ['call', crews, 'crewCount()(uint256)', '--rpc-url', RPC]).split(' ')[0])

// The simulation needs an address, not a signature. The treasury is the wallet that deployed the contract.
const from = process.env.OWNER_ADDRESS ?? read('cast', ['call', crews, 'treasury()(address)', '--rpc-url', RPC])
console.log(`wallet   ${from}\nbalance  ${Number(read('cast', ['balance', from, '--rpc-url', RPC])) / 1e18} ETH\ncrews    ${crews}, ${count()} so far`)

const flags = ['script', 'script/OpenCrews.s.sol:OpenCrews', '--sig', 'run(address)', crews, '--rpc-url', RPC, '--sender', from]
if (fork) flags.push('--broadcast', '--slow', '--unlocked')
if (send) {
  console.log('Founding is permanent and public. Type the wallet password to sign, or press Ctrl+C to stop.')
  flags.push('--broadcast', '--slow', ...keystore)
}
const out = execFileSync('forge', flags, { cwd, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] })
console.log(out.match(/OPENED \d+|Estimated (total gas|amount).*|.*Total Paid.*/g)?.join('\n') ?? out)
console.log(send || fork ? `Done. The contract now has ${count()} crews.` : 'Simulation passed. Nothing was sent.')
