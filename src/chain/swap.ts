import { encodeAbiParameters, encodeFunctionData, type Address, type PublicClient } from 'viem'
import { universalRouterAbi, v3QuoterAbi, v3RouterAbi, v4QuoterAbi } from './abis.ts'
import { ADDR, isEth, isNative } from './addresses.ts'
import { packActions, type PoolState, type TxRequest } from './ladder.ts'

export type Quote = { amountOut: bigint }

/** Uniswap's own quoters, run through eth_call against the current block. */
export async function quoteSwap(client: PublicClient, pool: PoolState, zeroForOne: boolean, amountIn: bigint): Promise<Quote> {
  const { key } = pool
  if (pool.venue === 3) {
    const { result } = await client.simulateContract({
      address: ADDR.v3Quoter,
      abi: v3QuoterAbi,
      functionName: 'quoteExactInputSingle',
      args: [
        {
          tokenIn: zeroForOne ? key.currency0 : key.currency1,
          tokenOut: zeroForOne ? key.currency1 : key.currency0,
          amountIn,
          fee: key.fee,
          sqrtPriceLimitX96: 0n,
        },
      ],
    })
    return { amountOut: result[0] }
  }
  const { result } = await client.simulateContract({
    address: ADDR.v4Quoter,
    abi: v4QuoterAbi,
    functionName: 'quoteExactInputSingle',
    args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: '0x' }],
  })
  return { amountOut: result[0] }
}

/** Who has to be approved to pull the input token. Null when the input is ETH. */
export function swapSpender(pool: PoolState, zeroForOne: boolean): Address | null {
  const tokenIn = zeroForOne ? pool.key.currency0 : pool.key.currency1
  if (pool.venue === 3) return isEth(tokenIn) ? null : ADDR.v3Router
  return isNative(tokenIn) ? null : ADDR.universalRouter
}

/** SwapRouter02 treats this address as "the router itself". */
const ROUTER_SELF: Address = '0x0000000000000000000000000000000000000002'

export function encodeSwap(
  pool: PoolState,
  zeroForOne: boolean,
  amountIn: bigint,
  minOut: bigint,
  owner: Address,
  deadline: bigint,
): TxRequest {
  const { key } = pool
  const tokenIn = zeroForOne ? key.currency0 : key.currency1
  const tokenOut = zeroForOne ? key.currency1 : key.currency0

  if (pool.venue === 3) {
    const toEth = isEth(tokenOut)
    const calls = [
      encodeFunctionData({
        abi: v3RouterAbi,
        functionName: 'exactInputSingle',
        args: [
          {
            tokenIn,
            tokenOut,
            fee: key.fee,
            recipient: toEth ? ROUTER_SELF : owner,
            amountIn,
            amountOutMinimum: minOut,
            sqrtPriceLimitX96: 0n,
          },
        ],
      }),
    ]
    if (toEth) calls.push(encodeFunctionData({ abi: v3RouterAbi, functionName: 'unwrapWETH9', args: [minOut, owner] }))
    return {
      to: ADDR.v3Router,
      value: isEth(tokenIn) ? amountIn : 0n,
      data: encodeFunctionData({ abi: v3RouterAbi, functionName: 'multicall', args: [deadline, calls] }),
    }
  }

  // Universal Router: V4_SWAP with SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL. This chain's router is
  // the release that carries a per-hop price floor before hookData; zero leaves it to minOut.
  const swap = encodeAbiParameters(
    [
      {
        type: 'tuple',
        components: [
          {
            name: 'poolKey',
            type: 'tuple',
            components: [
              { name: 'currency0', type: 'address' },
              { name: 'currency1', type: 'address' },
              { name: 'fee', type: 'uint24' },
              { name: 'tickSpacing', type: 'int24' },
              { name: 'hooks', type: 'address' },
            ],
          },
          { name: 'zeroForOne', type: 'bool' },
          { name: 'amountIn', type: 'uint128' },
          { name: 'amountOutMinimum', type: 'uint128' },
          { name: 'minHopPriceX36', type: 'uint256' },
          { name: 'hookData', type: 'bytes' },
        ],
      },
    ],
    [{ poolKey: key, zeroForOne, amountIn, amountOutMinimum: minOut, minHopPriceX36: 0n, hookData: '0x' }],
  )
  const pair = [{ type: 'address' }, { type: 'uint256' }] as const
  const input = encodeAbiParameters(
    [{ type: 'bytes' }, { type: 'bytes[]' }],
    [packActions([0x06, 0x0c, 0x0f]), [swap, encodeAbiParameters(pair, [tokenIn, amountIn]), encodeAbiParameters(pair, [tokenOut, minOut])]],
  )
  return {
    to: ADDR.universalRouter,
    value: isNative(tokenIn) ? amountIn : 0n,
    data: encodeFunctionData({ abi: universalRouterAbi, functionName: 'execute', args: ['0x10', [input], deadline] }),
  }
}
