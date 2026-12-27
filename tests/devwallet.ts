// Development only: a wallet for the local fork. It announces itself over EIP-6963 like a real
// extension and forwards everything to anvil, which signs for impersonated accounts.
const RPC = 'http://127.0.0.1:8546'
// Run localStorage.setItem('fork.me', '0x…') in the console to act as someone else.
const ME = localStorage.getItem('fork.me') ?? '0x00000000000000000000000000000000000beef1'
let id = 0
async function rpc(method: string, params: unknown[] = []) {
  const r = await fetch(RPC, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }), headers: { 'content-type': 'application/json' } })
  const j = await r.json()
  if (j.error) throw Object.assign(new Error(j.error.message), j.error)
  return j.result
}
const provider = {
  async request({ method, params }: { method: string; params?: unknown[] }) {
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [ME]
    if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null
    if (method === 'eth_sendTransaction') await rpc('anvil_impersonateAccount', [ME])
    return rpc(method, params)
  },
  on() {},
  removeListener() {},
}
const announce = () =>
  window.dispatchEvent(
    new CustomEvent('eip6963:announceProvider', {
      detail: Object.freeze({ info: { uuid: 'fork', name: 'Fork wallet', rdns: 'local.fork', icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="%239D3ECD"/></svg>' }, provider }),
    }),
  )
window.addEventListener('eip6963:requestProvider', announce)
announce()
export {}
