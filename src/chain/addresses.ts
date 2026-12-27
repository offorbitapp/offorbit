import type { Address } from 'viem'

// Robinhood Chain mainnet. Uniswap addresses come from Uniswap's own deployment page for chain 4663:
// https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments
export const CHAIN_ID = 4663
export const EXPLORER = 'https://robinhoodchain.blockscout.com'
export const PUBLIC_RPC = 'https://rpc.mainnet.chain.robinhood.com'

export const ZERO: Address = '0x0000000000000000000000000000000000000000'

export const ADDR = {
  weth: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',
  usdg: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
  multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11',
  permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  v3Factory: '0x1f7d7550B1b028f7571E69A784071F0205FD2EfA',
  v3Positions: '0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3',
  v3Quoter: '0x33e885eD0Ec9bF04EcfB19341582aADCb4c8A9E7',
  v3Router: '0xCaf681a66D020601342297493863E78C959E5cb2',
  v3TickLens: '0x7DfD4F31be6814D2906BDE155c3e1B146EAc1468',
  v4PoolManager: '0x8366a39CC670B4001A1121B8F6A443A643e40951',
  v4Positions: '0x58daec3116aae6D93017bAAea7749052E8a04fA7',
  v4StateView: '0xF3334192D15450CdD385c8B70e03f9A6bD9E673b',
  v4Quoter: '0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94',
  universalRouter: '0x8876789976dEcBfCbBbe364623C63652db8C0904',
  /** WETH/USDG 0.01%, the deepest v3 pool: the app's one ETH/USD reference. */
  ethUsdPool: '0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca',
} as const satisfies Record<string, Address>

/**
 * Every stock token Robinhood issues is a proxy pointing at this beacon. A token with a famous
 * ticker and a different beacon (or none) is somebody else's token.
 */
export const EQUITY_BEACON = '0xe10b6f6b275de231345c20d14ab812db62151b00'
export const BEACON_SLOT = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50'

export const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
export const isNative = (a: string) => same(a, ZERO)
export const isEth = (a: string) => isNative(a) || same(a, ADDR.weth)
export const isCash = (a: string) => isEth(a) || same(a, ADDR.usdg)
export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`
export const addressUrl = (a: string) => `${EXPLORER}/address/${a}`
