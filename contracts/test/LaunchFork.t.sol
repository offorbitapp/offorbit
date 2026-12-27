// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {OffOrbitLaunch, IV3Pool} from "../src/OffOrbitLaunch.sol";
import {OffOrbitCrews} from "../src/OffOrbitCrews.sol";

interface IRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata) external payable returns (uint256);
}

interface INft {
    function ownerOf(uint256) external view returns (address);
}

/// Runs against the live Uniswap deployment on Robinhood Chain: RH_RPC must be set.
contract LaunchForkTest is Test {
    address constant NPM = 0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3;
    address constant POSM = 0x58daec3116aae6D93017bAAea7749052E8a04fA7;
    address constant ROUTER = 0xCaf681a66D020601342297493863E78C959E5cb2;
    address constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    OffOrbitLaunch pad;
    address me = makeAddr("launcher");
    address trader = makeAddr("trader");

    function setUp() public {
        vm.createSelectFork(vm.envString("RH_RPC"));
        assertEq(block.chainid, 4663);
        pad = new OffOrbitLaunch(NPM);
        vm.deal(me, 10 ether);
        vm.deal(trader, 10 ether);
    }

    function _params(address pair, uint256 pairAmount, bool lock) internal pure returns (OffOrbitLaunch.Params memory) {
        return OffOrbitLaunch.Params({
            name: "Limb",
            symbol: "LIMB",
            supply: 1e9 * 1e18,
            poolBps: 9000,
            pair: pair,
            pairAmount: pairAmount,
            fee: 10000,
            lock: lock,
            image: "",
            note: "test",
            salt: bytes32(uint256(1))
        });
    }

    function test_launchLockedAgainstEthTradesAndPaysFees() public {
        vm.prank(me);
        (uint256 id, address coin, address pool, uint256 tokenId) = pad.launch{value: 1 ether}(_params(address(0), 1 ether, true));
        assertEq(INft(NPM).ownerOf(tokenId), address(pad));
        assertEq(IERC20(coin).balanceOf(address(pad)), 0);
        assertEq(IERC20(WETH).balanceOf(address(pad)), 0);
        assertGe(IERC20(coin).balanceOf(me), 1e8 * 1e18);
        OffOrbitLaunch.Launch memory l = pad.getLaunch(id);
        assertEq(l.pool, pool);
        assertApproxEqRel(l.seededPair, 1 ether, 1e12);
        assertApproxEqRel(l.seededCoin, 9e8 * 1e18, 1e12);

        vm.prank(trader);
        uint256 got = IRouter02(ROUTER).exactInputSingle{value: 0.1 ether}(
            IRouter02.ExactInputSingleParams(WETH, coin, 10000, trader, 0.1 ether, 0, 0)
        );
        assertGt(got, 0);
        assertEq(IERC20(coin).balanceOf(trader), got);

        pad.collect(id);
        assertApproxEqRel(IERC20(WETH).balanceOf(me), 0.001 ether + (1 ether - l.seededPair), 1e15);
        (bool found, uint256 back) = pad.launchOf(coin);
        assertTrue(found);
        assertEq(back, id);
    }

    function test_launchUnlockedAgainstUsdg() public {
        deal(USDG, me, 5_000e6);
        vm.startPrank(me);
        IERC20(USDG).approve(address(pad), 5_000e6);
        (uint256 id,, address pool, uint256 tokenId) = pad.launch(_params(USDG, 5_000e6, false));
        vm.stopPrank();
        assertEq(INft(NPM).ownerOf(tokenId), me);
        assertEq(IERC20(USDG).balanceOf(address(pad)), 0);
        (uint160 sqrtP,,,,,,) = IV3Pool(pool).slot0();
        assertGt(sqrtP, 0);
        vm.expectRevert(OffOrbitLaunch.NotLocked.selector);
        pad.collect(id);
    }

    function test_rejectsBadInput() public {
        OffOrbitLaunch.Params memory p = _params(address(0), 1 ether, true);
        vm.startPrank(me);
        vm.expectRevert(OffOrbitLaunch.BadValue.selector);
        pad.launch{value: 0.5 ether}(p);
        p.poolBps = 7999;
        vm.expectRevert(OffOrbitLaunch.BadSplit.selector);
        pad.launch{value: 1 ether}(p);
        p.poolBps = 9000;
        p.fee = 1234;
        vm.expectRevert(OffOrbitLaunch.BadFee.selector);
        pad.launch{value: 1 ether}(p);
        p.fee = 3000;
        p.pair = address(0xdead);
        vm.expectRevert(OffOrbitLaunch.BadPair.selector);
        pad.launch(p);
        vm.stopPrank();
    }

    function test_feeRecipientHandover() public {
        vm.prank(me);
        (uint256 id,,,) = pad.launch{value: 1 ether}(_params(address(0), 1 ether, true));
        vm.prank(trader);
        vm.expectRevert(OffOrbitLaunch.NotYours.selector);
        pad.setFeeRecipient(id, trader);
        vm.prank(me);
        pad.setFeeRecipient(id, trader);
        assertEq(pad.getLaunch(id).feeRecipient, trader);
    }

    function testFuzz_priceNeverOverflows(uint128 a0, uint128 a1) public view {
        a0 = uint128(bound(a0, 1e6, 1e30));
        a1 = uint128(bound(a1, 1e6, 1e30));
        uint256 r = pad.sqrtPriceFor(a0, a1);
        // price recovered from the root is within 0.01% of the ratio asked for
        uint256 lhs = (r * 1e9) >> 96;
        if (lhs > 1e6) assertApproxEqRel(lhs * lhs, (uint256(a1) * 1e18) / a0, 1e14);
    }

    function test_crewsAcceptARealV4Position() public {
        OffOrbitCrews crews = new OffOrbitCrews(NPM, POSM, me);
        uint256 id = 4589000;
        address owner;
        for (uint256 i; i < 40 && owner == address(0); ++i) {
            try INft(POSM).ownerOf(id - i) returns (address o) {
                owner = o;
                id = id - i;
            } catch {}
        }
        assertTrue(owner != address(0), "no live v4 position found");
        vm.startPrank(owner);
        uint256 crewId = crews.found("Real Position", "");
        crews.pledge(4, id);
        vm.stopPrank();
        assertEq(crews.getPledges(crewId)[0].tokenId, id);
    }
}
