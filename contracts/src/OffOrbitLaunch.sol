// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {OffOrbitCoin} from "./OffOrbitCoin.sol";

interface IWETH9 is IERC20 {
    function deposit() external payable;
}

interface IV3Factory {
    function feeAmountTickSpacing(uint24 fee) external view returns (int24);
}

interface IV3Pool {
    function slot0() external view returns (uint160 sqrtPriceX96, int24, uint16, uint16, uint16, uint8, bool);
}

interface IV3Positions {
    struct MintParams {
        address token0;
        address token1;
        uint24 fee;
        int24 tickLower;
        int24 tickUpper;
        uint256 amount0Desired;
        uint256 amount1Desired;
        uint256 amount0Min;
        uint256 amount1Min;
        address recipient;
        uint256 deadline;
    }

    struct CollectParams {
        uint256 tokenId;
        address recipient;
        uint128 amount0Max;
        uint128 amount1Max;
    }

    function factory() external view returns (address);
    function WETH9() external view returns (address);
    function createAndInitializePoolIfNecessary(address token0, address token1, uint24 fee, uint160 sqrtPriceX96)
        external
        payable
        returns (address pool);
    function mint(MintParams calldata params)
        external
        payable
        returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1);
    function collect(CollectParams calldata params) external payable returns (uint256 amount0, uint256 amount1);
}

/// @title OFFORBIT Launch
/// @notice One transaction: deploy a fixed-supply coin, open its Uniswap v3 pool against ETH or any
///         ERC-20, and seed it with one full-range position.
///
/// The position is either locked here or handed to the launcher. Locked means locked: this contract
/// has no function that moves a position NFT or decreases its liquidity. Trading fees stay
/// claimable, which is what burning an LP position gives up.
contract OffOrbitLaunch is IERC721Receiver, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MIN_POOL_BPS = 8_000;
    uint256 public constant MIN_SUPPLY = 1e18;
    uint256 public constant MAX_SUPPLY = 1e12 * 1e18;
    int24 private constant MAX_TICK = 887272;
    uint160 private constant MIN_SQRT = 4295128739;
    uint160 private constant MAX_SQRT = 1461446703485210103287273052203988822378723970342;

    IV3Positions public immutable positions;
    IV3Factory public immutable factory;
    IWETH9 public immutable weth;

    struct Params {
        string name;
        string symbol;
        uint256 supply;
        uint256 poolBps;
        address pair; // zero address: ETH, wrapped here
        uint256 pairAmount;
        uint24 fee;
        bool lock;
        string image;
        string note;
        bytes32 salt;
    }

    struct Launch {
        address coin;
        uint40 time;
        uint24 fee;
        bool locked;
        address pair;
        address pool;
        address creator;
        address feeRecipient;
        uint256 tokenId;
        uint256 supply;
        uint256 seededCoin;
        uint256 seededPair;
        string image;
        string note;
    }

    Launch[] private _launches;
    mapping(address coin => uint256 idPlusOne) private _idOf;

    event Launched(
        uint256 indexed id, address indexed coin, address indexed creator, address pair, address pool, uint256 tokenId
    );
    event FeesCollected(uint256 indexed id, address indexed to, uint256 amount0, uint256 amount1);
    event FeeRecipientChanged(uint256 indexed id, address indexed to);

    error BadName();
    error BadText();
    error BadSupply();
    error BadSplit();
    error BadPair();
    error BadFee();
    error BadValue();
    error BadPrice();
    error PoolTampered();
    error NotLocked();
    error NotYours();
    error OnlyPositions();

    constructor(address positions_) {
        positions = IV3Positions(positions_);
        factory = IV3Factory(IV3Positions(positions_).factory());
        weth = IWETH9(IV3Positions(positions_).WETH9());
    }

    // ------------------------------------------------------------------- launch

    function launch(Params calldata p)
        external
        payable
        nonReentrant
        returns (uint256 id, address coin, address pool, uint256 tokenId)
    {
        _checkText(p.name, 1, 48);
        _checkText(p.symbol, 1, 12);
        _checkText(p.image, 0, 200);
        _checkText(p.note, 0, 280);
        if (p.supply < MIN_SUPPLY || p.supply > MAX_SUPPLY) revert BadSupply();
        if (p.poolBps < MIN_POOL_BPS || p.poolBps > 10_000) revert BadSplit();
        int24 spacing = factory.feeAmountTickSpacing(p.fee);
        if (spacing == 0) revert BadFee();

        (address pair, uint256 pairAmount) = _takePair(p.pair, p.pairAmount);

        coin = address(
            new OffOrbitCoin{salt: keccak256(abi.encode(msg.sender, p.salt, _launches.length, block.timestamp))}(
                p.name, p.symbol, p.supply, address(this)
            )
        );
        uint256 coinAmount = (p.supply * p.poolBps) / 10_000;

        Seed memory s = _seed(coin, pair, coinAmount, pairAmount, p.fee, spacing, p.lock ? address(this) : msg.sender);
        pool = s.pool;
        tokenId = s.tokenId;

        // The unseeded share and any rounding dust go to the launcher. Nothing stays here.
        uint256 left = IERC20(coin).balanceOf(address(this));
        if (left != 0) IERC20(coin).safeTransfer(msg.sender, left);
        if (s.usedPair < pairAmount) IERC20(pair).safeTransfer(msg.sender, pairAmount - s.usedPair);

        id = _launches.length;
        Launch storage l = _launches.push();
        l.coin = coin;
        l.time = uint40(block.timestamp);
        l.fee = p.fee;
        l.locked = p.lock;
        l.pair = pair;
        l.pool = pool;
        l.creator = msg.sender;
        l.feeRecipient = msg.sender;
        l.tokenId = tokenId;
        l.supply = p.supply;
        l.seededCoin = s.usedCoin;
        l.seededPair = s.usedPair;
        l.image = p.image;
        l.note = p.note;
        _idOf[coin] = id + 1;
        emit Launched(id, coin, msg.sender, pair, pool, tokenId);
    }

    /// @notice Send a locked position's trading fees to its fee recipient. Anyone may trigger it.
    function collect(uint256 id) external nonReentrant returns (uint256 amount0, uint256 amount1) {
        Launch storage l = _launches[id];
        if (!l.locked) revert NotLocked();
        address to = l.feeRecipient;
        (amount0, amount1) = positions.collect(
            IV3Positions.CollectParams({
                tokenId: l.tokenId, recipient: to, amount0Max: type(uint128).max, amount1Max: type(uint128).max
            })
        );
        emit FeesCollected(id, to, amount0, amount1);
    }

    function setFeeRecipient(uint256 id, address to) external {
        Launch storage l = _launches[id];
        if (msg.sender != l.feeRecipient) revert NotYours();
        if (to == address(0)) revert BadPair();
        l.feeRecipient = to;
        emit FeeRecipientChanged(id, to);
    }

    // -------------------------------------------------------------------- views

    function launchCount() external view returns (uint256) {
        return _launches.length;
    }

    function getLaunch(uint256 id) external view returns (Launch memory) {
        return _launches[id];
    }

    function getLaunches(uint256 from, uint256 count) external view returns (Launch[] memory out) {
        uint256 n = _launches.length;
        if (from >= n) return out;
        uint256 left = n - from;
        out = new Launch[](count < left ? count : left);
        for (uint256 i; i < out.length; ++i) out[i] = _launches[from + i];
    }

    function launchOf(address coin) external view returns (bool found, uint256 id) {
        uint256 v = _idOf[coin];
        return v == 0 ? (false, 0) : (true, v - 1);
    }

    /// @notice The opening price for two seed amounts, in Uniswap's Q64.96 square-root form.
    function sqrtPriceFor(uint256 amount0, uint256 amount1) public pure returns (uint160) {
        if (amount0 == 0 || amount1 == 0) revert BadPrice();
        uint256 root;
        if (amount1 / amount0 < 1 << 64) root = Math.sqrt(Math.mulDiv(amount1, 1 << 192, amount0));
        else root = Math.sqrt(Math.mulDiv(amount1, 1 << 128, amount0)) << 32;
        if (root <= MIN_SQRT || root >= MAX_SQRT) revert BadPrice();
        return uint160(root);
    }

    function onERC721Received(address, address, uint256, bytes calldata) external view returns (bytes4) {
        if (msg.sender != address(positions)) revert OnlyPositions();
        return IERC721Receiver.onERC721Received.selector;
    }

    // ---------------------------------------------------------------- internals

    struct Seed {
        address pool;
        uint256 tokenId;
        uint256 usedCoin;
        uint256 usedPair;
    }

    /// @dev Credits what actually arrived, so a pair that taxes transfers cannot unbalance the seed.
    function _takePair(address pair, uint256 amount) private returns (address, uint256) {
        if (amount == 0) revert BadValue();
        if (pair == address(0)) {
            if (msg.value != amount) revert BadValue();
            weth.deposit{value: amount}();
            return (address(weth), amount);
        }
        if (msg.value != 0) revert BadValue();
        if (pair.code.length == 0) revert BadPair();
        uint256 before = IERC20(pair).balanceOf(address(this));
        IERC20(pair).safeTransferFrom(msg.sender, address(this), amount);
        uint256 got = IERC20(pair).balanceOf(address(this)) - before;
        if (got == 0) revert BadValue();
        return (pair, got);
    }

    function _seed(
        address coin,
        address pair,
        uint256 coinAmount,
        uint256 pairAmount,
        uint24 fee,
        int24 spacing,
        address to
    ) private returns (Seed memory s) {
        bool coinFirst = coin < pair;
        (address token0, address token1) = coinFirst ? (coin, pair) : (pair, coin);
        (uint256 a0, uint256 a1) = coinFirst ? (coinAmount, pairAmount) : (pairAmount, coinAmount);
        uint160 sqrtPrice = sqrtPriceFor(a0, a1);

        s.pool = positions.createAndInitializePoolIfNecessary(token0, token1, fee, sqrtPrice);
        // Someone who guessed the coin's address could have opened this pool first at another price.
        (uint160 opened,,,,,,) = IV3Pool(s.pool).slot0();
        if (opened != sqrtPrice) revert PoolTampered();

        IERC20(coin).forceApprove(address(positions), coinAmount);
        IERC20(pair).forceApprove(address(positions), pairAmount);
        int24 edge = (MAX_TICK / spacing) * spacing;
        uint256 used0;
        uint256 used1;
        (s.tokenId,, used0, used1) = positions.mint(
            IV3Positions.MintParams({
                token0: token0,
                token1: token1,
                fee: fee,
                tickLower: -edge,
                tickUpper: edge,
                amount0Desired: a0,
                amount1Desired: a1,
                amount0Min: 0,
                amount1Min: 0,
                recipient: to,
                deadline: block.timestamp
            })
        );
        IERC20(coin).forceApprove(address(positions), 0);
        IERC20(pair).forceApprove(address(positions), 0);
        (s.usedCoin, s.usedPair) = coinFirst ? (used0, used1) : (used1, used0);
    }

    function _checkText(string calldata text, uint256 min, uint256 max) private pure {
        bytes calldata b = bytes(text);
        if (b.length < min || b.length > max) revert BadText();
        for (uint256 i; i < b.length; ++i) {
            if (uint8(b[i]) < 0x20 || uint8(b[i]) == 0x7F) revert BadText();
        }
    }
}
