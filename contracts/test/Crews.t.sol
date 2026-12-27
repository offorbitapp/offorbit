// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {OffOrbitCrews} from "../src/OffOrbitCrews.sol";

contract MockPositions {
    mapping(uint256 => address) public owner;

    function set(uint256 id, address who) external {
        owner[id] = who;
    }

    function ownerOf(uint256 id) external view returns (address) {
        require(owner[id] != address(0), "missing");
        return owner[id];
    }
}

contract Reenter {
    OffOrbitCrews crews;
    uint256 id;

    constructor(OffOrbitCrews c) payable {
        crews = c;
    }

    function go(uint256 crewId) external {
        id = crewId;
        crews.buy{value: 1 ether}(crewId, 5);
        crews.sell(crewId, 2, 0);
    }

    receive() external payable {
        crews.sell(id, 1, 0);
    }
}

contract NoReceive {
    function buy(OffOrbitCrews c, uint256 id) external payable {
        c.buy{value: msg.value}(id, 1);
    }
}

contract CrewsTest is Test {
    OffOrbitCrews crews;
    MockPositions v3;
    MockPositions v4;
    address treasury = makeAddr("treasury");
    address a = makeAddr("a");
    address b = makeAddr("b");
    address c = makeAddr("c");
    address d = makeAddr("d");

    function setUp() public {
        vm.warp(1_800_000_000);
        v3 = new MockPositions();
        v4 = new MockPositions();
        crews = new OffOrbitCrews(address(v3), address(v4), treasury);
        address[4] memory who = [a, b, c, d];
        for (uint256 i; i < 4; ++i) vm.deal(who[i], 1000 ether);
    }

    function _found(address who, string memory name) internal returns (uint256 id) {
        vm.prank(who);
        id = crews.found(name, "motto");
    }

    function _recruit(address captain, uint256 id, address who) internal {
        vm.prank(captain);
        crews.setInvite(who, true);
        vm.prank(who);
        crews.join(id);
    }

    function test_foundGivesPassZeroForFree() public {
        uint256 id = _found(a, "Perigee");
        assertEq(id, 1);
        assertEq(crews.passes(id, a), 1);
        OffOrbitCrews.CrewView memory v = crews.getCrew(id);
        assertEq(v.captain, a);
        assertEq(v.supply, 1);
        assertEq(v.holders, 1);
        assertEq(v.members, 1);
        assertEq(address(crews).balance, 0);
    }

    function test_namesAreUniqueIgnoringCaseAndRejectLookalikes() public {
        _found(a, "Red Fan");
        vm.startPrank(b);
        vm.expectRevert(OffOrbitCrews.NameTaken.selector);
        crews.found("RED fan", "");
        string[6] memory bad = ["ab", " Red", "Red ", "Red  Fan", unicode"Rеd Fan", "abcdefghijklmnopqrstuvwxy"];
        for (uint256 i; i < bad.length; ++i) {
            vm.expectRevert(OffOrbitCrews.BadName.selector);
            crews.found(bad[i], "");
        }
        vm.stopPrank();
    }

    function testFuzz_priceMatchesTheLoop(uint16 supply, uint8 amount) public view {
        uint256 sum;
        for (uint256 i = supply; i < uint256(supply) + amount; ++i) sum += i * crews.PASS_STEP();
        assertEq(crews.price(supply, amount), sum);
    }

    function test_buyRefundsChangeAndSplitsFees() public {
        uint256 id = _found(a, "Perigee");
        _recruit(a, id, b);
        uint256 gross = crews.price(1, 10);
        uint256 quote = crews.quoteBuy(id, 10);
        assertEq(quote, gross + gross * 4 / 100 + gross / 100);
        uint256 before = c.balance;
        vm.prank(c);
        crews.buy{value: 1 ether}(id, 10);
        assertEq(before - c.balance, quote);
        assertEq(crews.withdrawable(a), gross * 2 / 100);
        assertEq(crews.withdrawable(b), gross * 2 / 100);
        assertEq(crews.withdrawable(treasury), gross / 100);
        vm.prank(c);
        vm.expectPartialRevert(OffOrbitCrews.Underpaid.selector);
        crews.buy{value: 1}(id, 1);
    }

    function test_sellHonoursMinimumAndLastPass() public {
        uint256 id = _found(a, "Perigee");
        vm.prank(c);
        crews.buy{value: 1 ether}(id, 5);
        uint256 quote = crews.quoteSell(id, 5);
        vm.prank(c);
        vm.expectPartialRevert(OffOrbitCrews.PayoutTooLow.selector);
        crews.sell(id, 5, quote + 1);
        uint256 before = c.balance;
        vm.prank(c);
        crews.sell(id, 5, quote);
        assertEq(c.balance - before, quote);
        assertEq(crews.getCrew(id).holders, 1);
        vm.prank(a);
        vm.expectRevert(OffOrbitCrews.LastPass.selector);
        crews.sell(id, 1, 0);
    }

    function test_newMembersEarnOnlyFromNow() public {
        uint256 id = _found(a, "Perigee");
        vm.prank(c);
        crews.buy{value: 1 ether}(id, 10);
        uint256 early = crews.withdrawable(a);
        _recruit(a, id, b);
        assertEq(crews.withdrawable(b), 0);
        vm.prank(c);
        crews.buy{value: 1 ether}(id, 10);
        assertGt(crews.withdrawable(b), 0);
        assertEq(crews.withdrawable(a) - early, crews.withdrawable(b));
    }

    function test_withdrawPaysOnce() public {
        uint256 id = _found(a, "Perigee");
        vm.prank(c);
        crews.buy{value: 1 ether}(id, 10);
        uint256 due = crews.withdrawable(a);
        uint256 before = a.balance;
        vm.prank(a);
        crews.withdraw();
        assertEq(a.balance - before, due);
        vm.prank(a);
        vm.expectRevert(OffOrbitCrews.NothingToWithdraw.selector);
        crews.withdraw();
    }

    function test_removalSettlesRevenueAndReleasesPledges() public {
        uint256 id = _found(a, "Perigee");
        _recruit(a, id, b);
        v3.set(7, b);
        v4.set(7, b);
        vm.startPrank(b);
        crews.pledge(3, 7);
        crews.pledge(4, 7);
        vm.stopPrank();
        assertEq(crews.getPledges(id).length, 2);
        vm.prank(c);
        crews.buy{value: 1 ether}(id, 10);
        uint256 due = crews.withdrawable(b);
        vm.prank(a);
        crews.removeMember(b);
        assertEq(crews.withdrawable(b), due);
        assertEq(crews.getPledges(id).length, 0);
        assertEq(crews.pledgedBy(crews.positionKey(3, 7)), address(0));
        vm.prank(c);
        crews.buy{value: 1 ether}(id, 10);
        assertEq(crews.withdrawable(b), due);
    }

    function test_pledgeNeedsOwnershipAndGoesStaleOnTransfer() public {
        uint256 id = _found(a, "Perigee");
        uint256 id2 = _found(b, "Apogee");
        v3.set(1, a);
        vm.prank(b);
        vm.expectRevert(OffOrbitCrews.NotYours.selector);
        crews.pledge(3, 1);
        vm.prank(a);
        crews.pledge(3, 1);
        vm.prank(a);
        vm.expectRevert(OffOrbitCrews.AlreadyPledged.selector);
        crews.pledge(3, 1);
        vm.prank(b);
        vm.expectRevert(OffOrbitCrews.NotYours.selector);
        crews.unpledge(3, 1);

        v3.set(1, b);
        vm.prank(b);
        crews.pledge(3, 1);
        assertEq(crews.getPledges(id).length, 0);
        assertEq(crews.getPledges(id2).length, 1);

        v3.set(1, address(0));
        vm.prank(d);
        crews.unpledge(3, 1);
        assertEq(crews.getPledges(id2).length, 0);
        vm.prank(b);
        vm.expectRevert(OffOrbitCrews.BadVenue.selector);
        crews.pledge(5, 1);
    }

    function test_logRules() public {
        uint256 id = _found(a, "Perigee");
        vm.prank(c);
        vm.expectRevert(OffOrbitCrews.NotEnoughPasses.selector);
        crews.post(id, "hello");
        vm.prank(c);
        crews.buy{value: 1 ether}(id, 1);
        vm.startPrank(c);
        crews.post(id, unicode"halo dari orbit");
        vm.expectRevert(OffOrbitCrews.TooSoon.selector);
        crews.post(id, "again");
        vm.warp(block.timestamp + 5);
        vm.expectRevert(OffOrbitCrews.BadText.selector);
        crews.post(id, "line\nbreak");
        vm.expectRevert(OffOrbitCrews.BadText.selector);
        crews.post(id, "");
        crews.post(id, "again");
        vm.stopPrank();
        OffOrbitCrews.Post[] memory posts = crews.getPosts(id, 0, 50);
        assertEq(posts.length, 2);
        assertEq(posts[1].text, "again");
        assertEq(crews.getPosts(id, 1, 50).length, 1);
        assertEq(crews.getPosts(id, 9, 50).length, 0);
    }

    function test_abandonAndTakeCommand() public {
        uint256 id = _found(a, "Perigee");
        vm.prank(c);
        crews.buy{value: 1 ether}(id, 3);
        vm.prank(a);
        crews.leave();
        uint256 gross = crews.price(4, 1);
        assertEq(crews.quoteBuy(id, 1), gross + gross / 100);
        vm.prank(d);
        vm.expectRevert(OffOrbitCrews.NotEnoughPasses.selector);
        crews.takeCommand(id);
        vm.prank(c);
        crews.takeCommand(id);
        assertEq(crews.getCrew(id).captain, c);
        vm.prank(a);
        vm.expectRevert(OffOrbitCrews.HasCaptain.selector);
        crews.takeCommand(id);
    }

    function test_captainPowersAndHandOver() public {
        uint256 id = _found(a, "Perigee");
        _recruit(a, id, b);
        vm.startPrank(b);
        vm.expectRevert(OffOrbitCrews.NotCaptain.selector);
        crews.setMotto("x");
        vm.expectRevert(OffOrbitCrews.NotCaptain.selector);
        crews.removeMember(a);
        vm.stopPrank();
        vm.startPrank(a);
        vm.expectRevert(OffOrbitCrews.HandOverFirst.selector);
        crews.leave();
        crews.handOver(b);
        crews.leave();
        vm.stopPrank();
        assertEq(crews.getCrew(id).captain, b);
        vm.prank(c);
        vm.expectRevert(OffOrbitCrews.NotInvited.selector);
        crews.join(id);
    }

    function test_memberCap() public {
        uint256 id = _found(a, "Perigee");
        for (uint160 i = 1; i < 32; ++i) _recruit(a, id, address(0x1000 + i));
        vm.prank(a);
        crews.setInvite(b, true);
        vm.prank(b);
        vm.expectRevert(OffOrbitCrews.CrewFull.selector);
        crews.join(id);
    }

    function test_reentrancyIsBlocked() public {
        uint256 id = _found(a, "Perigee");
        Reenter r = new Reenter{value: 2 ether}(crews);
        vm.expectRevert(OffOrbitCrews.TransferFailed.selector);
        r.go(id);
    }

    function test_buyerThatCannotReceiveOnlyHurtsItself() public {
        uint256 id = _found(a, "Perigee");
        NoReceive n = new NoReceive();
        uint256 q = crews.quoteBuy(id, 1);
        n.buy{value: q}(crews, id);
        vm.expectRevert(OffOrbitCrews.TransferFailed.selector);
        n.buy{value: 1 ether}(crews, id);
    }

    function test_treasuryCanOnlyNameASuccessor() public {
        vm.expectRevert(OffOrbitCrews.NotYours.selector);
        crews.proposeTreasury(a);
        vm.prank(treasury);
        crews.proposeTreasury(a);
        vm.prank(b);
        vm.expectRevert(OffOrbitCrews.NotYours.selector);
        crews.acceptTreasury();
        vm.prank(a);
        crews.acceptTreasury();
        assertEq(crews.treasury(), a);
    }

    function test_historyReadsBack() public {
        uint256 id = _found(a, "Perigee");
        uint256 id2 = _found(b, "Apogee");
        vm.startPrank(c);
        crews.buy{value: 1 ether}(id, 3);
        crews.buy{value: 1 ether}(id2, 2);
        crews.sell(id, 1, 0);
        vm.stopPrank();
        assertEq(crews.tradeCount(), 3);
        OffOrbitCrews.Trade[] memory t = crews.getCrewTrades(id, 0, 10);
        assertEq(t.length, 2);
        assertFalse(t[1].isBuy);
        assertEq(t[1].supplyAfter, 3);
        assertEq(crews.getTrades(1, 1)[0].crewId, id2);
        assertEq(crews.getCrews(0, 10).length, 2);
        assertEq(crews.getCrews(2, 10)[0].name, "Apogee");
    }
}

/// Random crews, trades, joins, exits and withdrawals must never leave the contract short.
contract CrewsHandler is Test {
    OffOrbitCrews public crews;
    MockPositions public v3;
    address[] public actors;

    constructor(OffOrbitCrews c, MockPositions p) {
        crews = c;
        v3 = p;
        for (uint160 i = 1; i <= 8; ++i) {
            actors.push(address(0xA000 + i));
            vm.deal(address(0xA000 + i), 1e6 ether);
        }
    }

    function _who(uint256 s) internal view returns (address) {
        return actors[s % actors.length];
    }

    function _crew(uint256 s) internal view returns (uint256) {
        uint256 n = crews.crewCount();
        return n == 0 ? 0 : (s % n) + 1;
    }

    function found(uint256 s, uint8 x) external {
        vm.prank(_who(s));
        try crews.found(string(abi.encodePacked("crew ", vm.toString(uint256(x)))), "") {} catch {}
    }

    function buy(uint256 s, uint256 k, uint256 n) external {
        uint256 id = _crew(k);
        if (id == 0) return;
        n = bound(n, 1, 60);
        uint256 q = crews.quoteBuy(id, n);
        vm.prank(_who(s));
        crews.buy{value: q + (s % 3)}(id, n);
    }

    function sell(uint256 s, uint256 k, uint256 n) external {
        uint256 id = _crew(k);
        if (id == 0) return;
        address w = _who(s);
        uint256 held = crews.passes(id, w);
        if (held == 0) return;
        vm.prank(w);
        try crews.sell(id, bound(n, 1, held), 0) {} catch {}
    }

    function join(uint256 s, uint256 k) external {
        uint256 id = _crew(k);
        if (id == 0) return;
        address cap = crews.getCrew(id).captain;
        address w = _who(s);
        if (cap == address(0)) {
            vm.prank(w);
            try crews.takeCommand(id) {} catch {}
            return;
        }
        vm.prank(cap);
        crews.setInvite(w, true);
        vm.prank(w);
        try crews.join(id) {} catch {}
    }

    function leave(uint256 s) external {
        vm.prank(_who(s));
        try crews.leave() {} catch {}
    }

    function withdraw(uint256 s) external {
        vm.prank(_who(s));
        try crews.withdraw() {} catch {}
    }

    function count() external view returns (uint256) {
        return actors.length;
    }
}

contract CrewsInvariant is Test {
    OffOrbitCrews crews;
    CrewsHandler h;
    address treasury = address(0x7777);

    function setUp() public {
        MockPositions v3 = new MockPositions();
        crews = new OffOrbitCrews(address(v3), address(v3), treasury);
        h = new CrewsHandler(crews, v3);
        targetContract(address(h));
    }

    function invariant_solventToTheWei() public view {
        uint256 owed = crews.withdrawable(treasury);
        for (uint256 i; i < h.count(); ++i) owed += crews.withdrawable(h.actors(i));
        uint256 n = crews.crewCount();
        uint256 reserve;
        for (uint256 id = 1; id <= n; ++id) reserve += crews.price(0, crews.getCrew(id).supply);
        uint256 bal = address(crews).balance;
        assertGe(bal, owed + reserve, "short");
        // The only surplus is division dust: under one wei per member seat, per crew.
        assertLe(bal - owed - reserve, n * 32, "unexplained surplus");
    }

    function invariant_supplyMatchesBalances() public view {
        uint256 n = crews.crewCount();
        for (uint256 id = 1; id <= n; ++id) {
            uint256 sum;
            uint256 holders;
            for (uint256 i; i < h.count(); ++i) {
                uint256 p = crews.passes(id, h.actors(i));
                sum += p;
                if (p != 0) ++holders;
            }
            OffOrbitCrews.CrewView memory v = crews.getCrew(id);
            assertEq(v.supply, sum);
            assertEq(v.holders, holders);
        }
    }
}
