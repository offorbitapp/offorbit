// Unlocks the deployer keystore. The password is typed in the terminal, never shown and never stored.
import { createDecipheriv, pbkdf2Sync, scryptSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { keccak256 } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

export const OWNER = process.env.OWNER_ADDRESS ?? '0xF7949AE881Ebba4760C733B39F944E228dab3f94'
const file = process.env.OWNER_KEYSTORE ?? join(homedir(), '.foundry/keystores/offorbit-owner')

const ask = () => new Promise((done) => {
  process.stdout.write('  Password wallet offorbit-owner (tidak tampil): ')
  let typed = ''
  process.stdin.setEncoding('utf8')
  if (!process.stdin.isTTY) { process.stdin.on('data', (d) => { typed += d }).on('end', () => done(typed.trimEnd())); return }
  process.stdin.setRawMode(true)
  process.stdin.resume()
  process.stdin.on('data', function on(part) {
    for (const ch of part) {
      if (ch === '\u0003') { process.stdin.setRawMode(false); console.log('\n  Dibatalkan.'); process.exit(1) }
      if (ch === '\r' || ch === '\n') { process.stdin.setRawMode(false); process.stdin.pause(); process.stdin.off('data', on); console.log(); done(typed); return }
      typed = ch === '\u007f' ? typed.slice(0, -1) : ch >= ' ' ? typed + ch : typed
    }
  })
})
const open = (password) => {
  const store = JSON.parse(readFileSync(file, 'utf8'))
  const k = store.crypto ?? store.Crypto
  const [p, text] = [k.kdfparams, Buffer.from(k.ciphertext, 'hex')]
  const salt = Buffer.from(p.salt, 'hex')
  const key = k.kdf === 'scrypt' ? scryptSync(password, salt, p.dklen, { N: p.n, r: p.r, p: p.p, maxmem: 2 ** 30 }) : pbkdf2Sync(password, salt, p.c, p.dklen, 'sha256')
  if (keccak256(Buffer.concat([key.subarray(16, 32), text])).slice(2) !== k.mac) return
  const d = createDecipheriv(k.cipher, key.subarray(0, 16), Buffer.from(k.cipherparams.iv, 'hex'))
  return privateKeyToAccount(`0x${Buffer.concat([d.update(text), d.final()]).toString('hex')}`)
}

export async function unlock() {
  for (let i = 0; i < 5; i++) {
    const account = open(await ask())
    if (account && account.address.toLowerCase() !== OWNER.toLowerCase()) throw new Error('keystore ini bukan wallet deployer')
    if (account) return account
    console.log('  Password salah, coba lagi.')
    if (!process.stdin.isTTY) break
  }
  process.exit(1)
}
