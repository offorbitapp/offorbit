import { createPublicClient, defineChain, http, type PublicClient } from 'viem'
import { ADDR, CHAIN_ID, EXPLORER, PUBLIC_RPC } from './addresses.ts'

export const robinhood = defineChain({
  id: CHAIN_ID,
  name: 'Robinhood Chain',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [PUBLIC_RPC] } },
  blockExplorers: { default: { name: 'Blockscout', url: EXPLORER } },
  contracts: { multicall3: { address: ADDR.multicall3 } },
})

/**
 * Reads go through this site's own /api/rpc, which tries several upstream nodes in turn. Some
 * networks hijack DNS for the public endpoint, and a page that only knew that one would be blank.
 */
export const makeClient = (url: string): PublicClient =>
  createPublicClient({
    chain: robinhood,
    transport: http(url, { batch: { batchSize: 20, wait: 16 }, retryCount: 2, timeout: 20_000 }),
    batch: { multicall: { wait: 16, batchSize: 4096 } },
    pollingInterval: 1500,
  }) as PublicClient
