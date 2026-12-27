import { parseAbi } from 'viem'

export const erc20Abi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
])

export const permit2Abi = parseAbi([
  'function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)',
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
])

export const v3FactoryAbi = parseAbi(['function getPool(address, address, uint24) view returns (address)'])

export const v3PoolAbi = parseAbi([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function fee() view returns (uint24)',
  'function tickSpacing() view returns (int24)',
  'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
])

export const v3PositionsAbi = parseAbi([
  'struct MintParams { address token0; address token1; uint24 fee; int24 tickLower; int24 tickUpper; uint256 amount0Desired; uint256 amount1Desired; uint256 amount0Min; uint256 amount1Min; address recipient; uint256 deadline; }',
  'struct DecreaseLiquidityParams { uint256 tokenId; uint128 liquidity; uint256 amount0Min; uint256 amount1Min; uint256 deadline; }',
  'struct CollectParams { uint256 tokenId; address recipient; uint128 amount0Max; uint128 amount1Max; }',
  'function mint(MintParams params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function decreaseLiquidity(DecreaseLiquidityParams params) payable returns (uint256 amount0, uint256 amount1)',
  'function collect(CollectParams params) payable returns (uint256 amount0, uint256 amount1)',
  'function burn(uint256 tokenId) payable',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
  'function refundETH() payable',
  'function unwrapWETH9(uint256 amountMinimum, address recipient) payable',
  'function sweepToken(address token, uint256 amountMinimum, address recipient) payable',
  'function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function balanceOf(address) view returns (uint256)',
  'function ownerOf(uint256) view returns (address)',
  'function tokenOfOwnerByIndex(address, uint256) view returns (uint256)',
])

export const v3TickLensAbi = parseAbi([
  'struct PopulatedTick { int24 tick; int128 liquidityNet; uint128 liquidityGross; }',
  'function getPopulatedTicksInWord(address pool, int16 tickBitmapIndex) view returns (PopulatedTick[] populatedTicks)',
])

export const v3QuoterAbi = parseAbi([
  'struct QuoteExactInputSingleParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }',
  'function quoteExactInputSingle(QuoteExactInputSingleParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
])

export const v3RouterAbi = parseAbi([
  'struct ExactInputSingleParams { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }',
  'function exactInputSingle(ExactInputSingleParams params) payable returns (uint256 amountOut)',
  'function unwrapWETH9(uint256 amountMinimum, address recipient) payable',
  'function multicall(uint256 deadline, bytes[] data) payable returns (bytes[])',
])

export const v4PositionsAbi = parseAbi([
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'function modifyLiquidities(bytes unlockData, uint256 deadline) payable',
  'function poolKeys(bytes25 poolId) view returns (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)',
  'function getPoolAndPositionInfo(uint256 tokenId) view returns (PoolKey poolKey, uint256 info)',
  'function getPositionLiquidity(uint256 tokenId) view returns (uint128)',
  'function ownerOf(uint256) view returns (address)',
  'function nextTokenId() view returns (uint256)',
])

export const v4StateViewAbi = parseAbi([
  'function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)',
  'function getLiquidity(bytes32 poolId) view returns (uint128)',
  'function getTickBitmap(bytes32 poolId, int16 tick) view returns (uint256)',
  'function getTickLiquidity(bytes32 poolId, int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet)',
  'function getFeeGrowthInside(bytes32 poolId, int24 tickLower, int24 tickUpper) view returns (uint256 feeGrowthInside0X128, uint256 feeGrowthInside1X128)',
  'function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)',
])

export const v4QuoterAbi = parseAbi([
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }',
  'function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)',
])

export const universalRouterAbi = parseAbi([
  'function execute(bytes commands, bytes[] inputs, uint256 deadline) payable',
])

export const crewsAbi = parseAbi([
  'struct CrewView { uint256 id; address captain; uint256 foundedAt; uint256 members; uint256 supply; uint256 holders; uint256 feesEarned; uint256 volume; uint256 posts; uint256 trades; string name; string motto; }',
  'struct MemberView { address who; uint256 joinedAt; uint256 passes; uint256 pending; }',
  'struct PledgeView { address who; uint8 venue; uint256 time; uint256 tokenId; }',
  'struct Pledge { uint8 venue; uint40 time; uint256 tokenId; }',
  'struct AccountView { uint256 crewId; uint256 withdrawable; uint256 lastPostAt; Pledge[] pledges; }',
  'struct Trade { address trader; uint40 time; uint32 crewId; bool isBuy; uint32 amount; uint32 supplyAfter; uint128 value; }',
  'struct Post { address author; uint40 time; string text; }',
  'function crewCount() view returns (uint256)',
  'function tradeCount() view returns (uint256)',
  'function treasury() view returns (address)',
  'function getCrew(uint256 crewId) view returns (CrewView)',
  'function getCrews(uint256 from, uint256 count) view returns (CrewView[])',
  'function getMembers(uint256 crewId) view returns (MemberView[])',
  'function getPledges(uint256 crewId) view returns (PledgeView[])',
  'function getPosts(uint256 crewId, uint256 from, uint256 count) view returns (Post[])',
  'function getTrades(uint256 from, uint256 count) view returns (Trade[])',
  'function getCrewTrades(uint256 crewId, uint256 from, uint256 count) view returns (Trade[])',
  'function getAccount(address who) view returns (AccountView)',
  'function passes(uint256 crewId, address who) view returns (uint256)',
  'function invited(uint256 crewId, address who) view returns (bool)',
  'function price(uint256 supply, uint256 amount) pure returns (uint256)',
  'function quoteBuy(uint256 crewId, uint256 amount) view returns (uint256)',
  'function quoteSell(uint256 crewId, uint256 amount) view returns (uint256)',
  'function withdrawable(address who) view returns (uint256)',
  'function found(string name, string motto) returns (uint256 crewId)',
  'function setMotto(string motto)',
  'function setInvite(address who, bool open)',
  'function join(uint256 crewId)',
  'function leave()',
  'function removeMember(address who)',
  'function handOver(address to)',
  'function takeCommand(uint256 crewId)',
  'function buy(uint256 crewId, uint256 amount) payable',
  'function sell(uint256 crewId, uint256 amount, uint256 minPayout)',
  'function withdraw()',
  'function pledge(uint8 venue, uint256 tokenId)',
  'function unpledge(uint8 venue, uint256 tokenId)',
  'function post(uint256 crewId, string text)',
  'error NoSuchCrew()', 'error BadName()', 'error NameTaken()', 'error BadText()', 'error BadAmount()',
  'error Underpaid(uint256 required)', 'error PayoutTooLow(uint256 payout)', 'error NotEnoughPasses()', 'error LastPass()',
  'error AlreadyInCrew()', 'error NotInCrew()', 'error NotCaptain()', 'error NotInvited()', 'error CrewFull()',
  'error HandOverFirst()', 'error HasCaptain()', 'error NotYours()', 'error TooManyPledges()', 'error AlreadyPledged()',
  'error BadVenue()', 'error TooSoon()', 'error NothingToWithdraw()', 'error TransferFailed()', 'error ZeroAddress()',
])

export const launchAbi = parseAbi([
  'struct Params { string name; string symbol; uint256 supply; uint256 poolBps; address pair; uint256 pairAmount; uint24 fee; bool lock; string image; string note; bytes32 salt; }',
  'struct Launch { address coin; uint40 time; uint24 fee; bool locked; address pair; address pool; address creator; address feeRecipient; uint256 tokenId; uint256 supply; uint256 seededCoin; uint256 seededPair; string image; string note; }',
  'function launch(Params p) payable returns (uint256 id, address coin, address pool, uint256 tokenId)',
  'function collect(uint256 id) returns (uint256 amount0, uint256 amount1)',
  'function setFeeRecipient(uint256 id, address to)',
  'function launchCount() view returns (uint256)',
  'function getLaunch(uint256 id) view returns (Launch)',
  'function getLaunches(uint256 from, uint256 count) view returns (Launch[])',
  'function launchOf(address coin) view returns (bool found, uint256 id)',
  'event Launched(uint256 indexed id, address indexed coin, address indexed creator, address pair, address pool, uint256 tokenId)',
  'error BadName()', 'error BadText()', 'error BadSupply()', 'error BadSplit()', 'error BadPair()', 'error BadFee()',
  'error BadValue()', 'error BadPrice()', 'error PoolTampered()', 'error NotLocked()', 'error NotYours()', 'error OnlyPositions()',
])
