import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createWalletClient, custom, getAddress, type Address, type EIP1193Provider, type WalletClient } from 'viem'
import { CHAIN_ID, EXPLORER, PUBLIC_RPC } from '../chain/addresses.ts'
import { robinhood } from '../chain/client.ts'

export type WalletOption = { rdns: string; name: string; icon: string; provider: EIP1193Provider }
type Ctx = {
  address: Address | null
  options: WalletOption[]
  picking: boolean
  setPicking: (open: boolean) => void
  connect: (o: WalletOption) => Promise<void>
  disconnect: () => void
  /** A client on Robinhood Chain, switching the wallet there first if it is elsewhere. */
  signer: () => Promise<WalletClient>
}
const WalletContext = createContext<Ctx>(null!)
export const useWallet = () => use(WalletContext)
const KEY = 'offorbit.wallet'

export function WalletProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<WalletOption[]>([])
  const [address, setAddress] = useState<Address | null>(null)
  const [picking, setPicking] = useState(false)
  const active = useRef<EIP1193Provider | null>(null)

  useEffect(() => {
    const found = new Map<string, WalletOption>()
    const onAnnounce = (e: Event) => {
      const { info, provider } = (e as CustomEvent).detail ?? {}
      if (!info?.rdns || !provider || found.has(info.rdns)) return
      found.set(info.rdns, { rdns: info.rdns, name: String(info.name).slice(0, 40), icon: String(info.icon), provider })
      setOptions([...found.values()])
    }
    addEventListener('eip6963:announceProvider', onAnnounce)
    dispatchEvent(new Event('eip6963:requestProvider'))
    // Wallet browsers on phones often only set window.ethereum.
    const timer = setTimeout(() => {
      const legacy = (window as unknown as { ethereum?: EIP1193Provider }).ethereum
      if (!found.size && legacy) setOptions([{ rdns: 'injected', name: 'Browser wallet', icon: '', provider: legacy }])
    }, 400)
    return () => {
      removeEventListener('eip6963:announceProvider', onAnnounce)
      clearTimeout(timer)
    }
  }, [])

  const attach = useCallback((o: WalletOption, accounts: readonly string[]) => {
    active.current = o.provider
    setAddress(accounts[0] ? getAddress(accounts[0]) : null)
    try { localStorage.setItem(KEY, o.rdns) } catch { /* private mode */ }
  }, [])

  // Pick up a wallet that is already connected, without prompting.
  useEffect(() => {
    if (address) return
    let saved: string | null = null
    try { saved = localStorage.getItem(KEY) } catch { /* private mode */ }
    const o = options.find((x) => x.rdns === saved)
    if (o) o.provider.request({ method: 'eth_accounts' }).then((a) => a.length && attach(o, a)).catch(() => {})
  }, [options, address, attach])

  useEffect(() => {
    const p = active.current
    if (!p || !address) return
    const onAccounts = (a: Address[]) => setAddress(a[0] ? getAddress(a[0]) : null)
    p.on('accountsChanged', onAccounts)
    return () => p.removeListener('accountsChanged', onAccounts)
  }, [address])

  const value = useMemo<Ctx>(
    () => ({
      address, options, picking, setPicking,
      async connect(o) {
        attach(o, await o.provider.request({ method: 'eth_requestAccounts' }))
        setPicking(false)
      },
      disconnect() {
        active.current = null
        setAddress(null)
        try { localStorage.removeItem(KEY) } catch { /* private mode */ }
      },
      async signer() {
        const p = active.current
        if (!p || !address) throw new Error('Connect a wallet first.')
        const hex = `0x${CHAIN_ID.toString(16)}` as const
        if (Number(await p.request({ method: 'eth_chainId' })) !== CHAIN_ID) {
          try {
            await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] })
          } catch (e) {
            if ((e as { code?: number }).code === 4001) throw e
            await p.request({
              method: 'wallet_addEthereumChain',
              params: [{ chainId: hex, chainName: robinhood.name, nativeCurrency: robinhood.nativeCurrency, rpcUrls: [PUBLIC_RPC], blockExplorerUrls: [EXPLORER] }],
            })
          }
          if (Number(await p.request({ method: 'eth_chainId' })) !== CHAIN_ID) throw new Error('Switch your wallet to Robinhood Chain, then try again.')
        }
        return createWalletClient({ account: address, chain: robinhood, transport: custom(p) })
      },
    }),
    [address, options, picking, attach],
  )
  return <WalletContext value={value}>{children}</WalletContext>
}
