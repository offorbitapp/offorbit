// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IOwnerOf {
    function ownerOf(uint256 tokenId) external view returns (address);
}

/// @title OFFORBIT Crews
/// @notice Liquidity crews on Robinhood Chain: a pass market, a member revenue split, pledged
///         Uniswap positions and an on-chain log, in one contract with no admin and no upgrade path.
///
/// Money rules, in full:
///   1. ETH enters only through `buy`.
///   2. ETH leaves only to `msg.sender`: a refund, a sale payout, or a `withdraw`.
///   3. balance == reserve behind every pass + every credit not withdrawn yet.
///
/// History (trades, posts) is kept in storage rather than only in events, so any client can render
/// the whole app with eth_call. There is no indexer to trust or to go down.
contract OffOrbitCrews is ReentrancyGuard {
    // ---------------------------------------------------------------- constants

    /// @notice Pass number n (counting from 0) costs n * PASS_STEP before fees.
    uint256 public constant PASS_STEP = 0.0001 ether;
    uint256 public constant CREW_FEE_BPS = 400;
    uint256 public constant PROTOCOL_FEE_BPS = 100;
    uint256 public constant MAX_MEMBERS = 32;
    uint256 public constant MAX_PLEDGES = 8;
    uint256 public constant MAX_TRADE = 500;
    uint256 public constant MAX_POST_BYTES = 280;
    uint256 public constant MAX_MOTTO_BYTES = 120;
    uint256 public constant POST_COOLDOWN = 5 seconds;

    uint8 public constant VENUE_V3 = 3;
    uint8 public constant VENUE_V4 = 4;

    IOwnerOf public immutable v3Positions;
    IOwnerOf public immutable v4Positions;

    // ------------------------------------------------------------------ storage

    struct Crew {
        address captain;
        uint40 foundedAt;
        uint32 supply;
        uint32 holders;
        uint256 accPerMember;
        uint256 carry;
        uint128 feesEarned;
        uint128 volume;
        string name;
        string motto;
        address[] members;
    }

    struct Member {
        uint32 crewId;
        uint32 index;
        uint40 joinedAt;
        uint256 debt;
    }

    struct Pledge {
        uint8 venue;
        uint40 time;
        uint256 tokenId;
    }

    struct Trade {
        address trader;
        uint40 time;
        uint32 crewId;
        bool isBuy;
        uint32 amount;
        uint32 supplyAfter;
        uint128 value;
    }

    struct Post {
        address author;
        uint40 time;
        string text;
    }

    address public treasury;
    address public pendingTreasury;

    /// @dev Index 0 is a sentinel, so crew id 0 always means "none".
    Crew[] private _crews;
    Trade[] private _trades;

    mapping(uint256 crewId => mapping(address => uint256)) public passes;
    mapping(uint256 crewId => mapping(address => bool)) public invited;
    mapping(uint256 crewId => uint32[]) private _crewTrades;
    mapping(uint256 crewId => Post[]) private _posts;
    mapping(address => Member) private _member;
    mapping(address => Pledge[]) private _pledges;
    mapping(bytes32 positionKey => address) public pledgedBy;
    mapping(address => uint256) public lastPostAt;
    mapping(address => uint256) public credit;
    mapping(bytes32 nameKey => uint256) public crewIdByNameKey;

    // ------------------------------------------------------------------- events

    event CrewFounded(uint256 indexed crewId, address indexed captain, string name);
    event MottoChanged(uint256 indexed crewId, string motto);
    event CaptainChanged(uint256 indexed crewId, address indexed captain);
    event Invited(uint256 indexed crewId, address indexed who, bool open);
    event MemberJoined(uint256 indexed crewId, address indexed who);
    event MemberLeft(uint256 indexed crewId, address indexed who);
    event PassTrade(
        uint256 indexed crewId, address indexed trader, bool isBuy, uint256 amount, uint256 value, uint256 supplyAfter
    );
    event Pledged(uint256 indexed crewId, address indexed who, uint8 venue, uint256 tokenId);
    event Unpledged(uint256 indexed crewId, address indexed who, uint8 venue, uint256 tokenId);
    event Posted(uint256 indexed crewId, address indexed author, string text);
    event Withdrawn(address indexed who, uint256 value);
    event TreasuryChanged(address indexed treasury);

    // ------------------------------------------------------------------- errors

    error NoSuchCrew();
    error BadName();
    error NameTaken();
    error BadText();
    error BadAmount();
    error Underpaid(uint256 required);
    error PayoutTooLow(uint256 payout);
    error NotEnoughPasses();
    error LastPass();
    error AlreadyInCrew();
    error NotInCrew();
    error NotCaptain();
    error NotInvited();
    error CrewFull();
    error HandOverFirst();
    error HasCaptain();
    error NotYours();
    error TooManyPledges();
    error AlreadyPledged();
    error BadVenue();
    error TooSoon();
    error NothingToWithdraw();
    error TransferFailed();
    error ZeroAddress();

    // -------------------------------------------------------------- constructor

    constructor(address v3Positions_, address v4Positions_, address treasury_) {
        if (v3Positions_ == address(0) || v4Positions_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        v3Positions = IOwnerOf(v3Positions_);
        v4Positions = IOwnerOf(v4Positions_);
        treasury = treasury_;
        _crews.push();
    }

    // -------------------------------------------------------------------- crews

    /// @notice Found a crew. The founder becomes captain and gets pass zero, which costs nothing.
    function found(string calldata name, string calldata motto) external returns (uint256 crewId) {
        if (_member[msg.sender].crewId != 0) revert AlreadyInCrew();
        bytes32 key = _nameKey(name);
        if (crewIdByNameKey[key] != 0) revert NameTaken();
        _checkText(motto, 0, MAX_MOTTO_BYTES);

        crewId = _crews.length;
        Crew storage c = _crews.push();
        c.captain = msg.sender;
        c.foundedAt = uint40(block.timestamp);
        c.name = name;
        c.motto = motto;
        c.supply = 1;
        c.holders = 1;
        passes[crewId][msg.sender] = 1;
        crewIdByNameKey[key] = crewId;

        emit CrewFounded(crewId, msg.sender, name);
        _addMember(crewId, c, msg.sender);
    }

    function setMotto(string calldata motto) external {
        (uint256 crewId, Crew storage c) = _asCaptain();
        _checkText(motto, 0, MAX_MOTTO_BYTES);
        c.motto = motto;
        emit MottoChanged(crewId, motto);
    }

    function setInvite(address who, bool open) external {
        (uint256 crewId,) = _asCaptain();
        invited[crewId][who] = open;
        emit Invited(crewId, who, open);
    }

    /// @notice Take up an open invite. Joining needs the member's own signature: nobody is drafted.
    function join(uint256 crewId) external {
        Crew storage c = _crew(crewId);
        if (_member[msg.sender].crewId != 0) revert AlreadyInCrew();
        if (!invited[crewId][msg.sender]) revert NotInvited();
        invited[crewId][msg.sender] = false;
        _addMember(crewId, c, msg.sender);
    }

    /// @notice Leave. Whatever you earned moves to your credit; your pledges are released.
    ///         A captain hands over first, unless they are the only member left.
    function leave() external {
        uint256 crewId = _member[msg.sender].crewId;
        if (crewId == 0) revert NotInCrew();
        Crew storage c = _crews[crewId];
        if (c.captain == msg.sender) {
            if (c.members.length > 1) revert HandOverFirst();
            c.captain = address(0);
            emit CaptainChanged(crewId, address(0));
        }
        _dropMember(crewId, c, msg.sender);
    }

    function removeMember(address who) external {
        (uint256 crewId, Crew storage c) = _asCaptain();
        if (who == msg.sender) revert HandOverFirst();
        if (_member[who].crewId != crewId) revert NotInCrew();
        _dropMember(crewId, c, who);
    }

    function handOver(address to) external {
        (uint256 crewId, Crew storage c) = _asCaptain();
        if (_member[to].crewId != crewId) revert NotInCrew();
        c.captain = to;
        emit CaptainChanged(crewId, to);
    }

    /// @notice A crew whose last member left has no captain. Any pass holder can pick it up.
    function takeCommand(uint256 crewId) external {
        Crew storage c = _crew(crewId);
        if (c.captain != address(0)) revert HasCaptain();
        if (_member[msg.sender].crewId != 0) revert AlreadyInCrew();
        if (passes[crewId][msg.sender] == 0) revert NotEnoughPasses();
        c.captain = msg.sender;
        emit CaptainChanged(crewId, msg.sender);
        _addMember(crewId, c, msg.sender);
    }

    // ------------------------------------------------------------------- passes

    /// @notice Sum of n * PASS_STEP for n in [supply, supply + amount).
    function price(uint256 supply, uint256 amount) public pure returns (uint256) {
        if (amount == 0) return 0;
        return PASS_STEP * (amount * supply + (amount * (amount - 1)) / 2);
    }

    /// @notice What `buy` will charge right now, fees included.
    function quoteBuy(uint256 crewId, uint256 amount) public view returns (uint256) {
        Crew storage c = _crew(crewId);
        uint256 gross = price(c.supply, amount);
        (uint256 crewFee, uint256 protocolFee) = _fees(c, gross);
        return gross + crewFee + protocolFee;
    }

    /// @notice What `sell` will pay right now, fees taken off.
    function quoteSell(uint256 crewId, uint256 amount) public view returns (uint256) {
        Crew storage c = _crew(crewId);
        if (amount >= c.supply) revert LastPass();
        uint256 gross = price(c.supply - amount, amount);
        (uint256 crewFee, uint256 protocolFee) = _fees(c, gross);
        return gross - crewFee - protocolFee;
    }

    /// @notice Buy passes. `msg.value` is the most you will pay; the rest comes back in this call.
    function buy(uint256 crewId, uint256 amount) external payable nonReentrant {
        Crew storage c = _crew(crewId);
        if (amount == 0 || amount > MAX_TRADE) revert BadAmount();
        uint256 supply = c.supply;
        uint256 gross = price(supply, amount);
        (uint256 crewFee, uint256 protocolFee) = _fees(c, gross);
        uint256 total = gross + crewFee + protocolFee;
        if (msg.value < total) revert Underpaid(total);

        uint256 held = passes[crewId][msg.sender];
        if (held == 0) c.holders += 1;
        passes[crewId][msg.sender] = held + amount;
        c.supply = uint32(supply + amount);
        _book(crewId, c, true, amount, gross, crewFee, protocolFee);

        if (msg.value > total) _send(msg.sender, msg.value - total);
    }

    /// @notice Sell passes back to the curve, or revert if the payout is below `minPayout`.
    function sell(uint256 crewId, uint256 amount, uint256 minPayout) external nonReentrant {
        Crew storage c = _crew(crewId);
        if (amount == 0 || amount > MAX_TRADE) revert BadAmount();
        uint256 held = passes[crewId][msg.sender];
        if (held < amount) revert NotEnoughPasses();
        uint256 supply = c.supply;
        if (amount >= supply) revert LastPass();

        uint256 gross = price(supply - amount, amount);
        (uint256 crewFee, uint256 protocolFee) = _fees(c, gross);
        uint256 payout = gross - crewFee - protocolFee;
        if (payout < minPayout) revert PayoutTooLow(payout);

        if (held == amount) c.holders -= 1;
        passes[crewId][msg.sender] = held - amount;
        c.supply = uint32(supply - amount);
        _book(crewId, c, false, amount, gross, crewFee, protocolFee);

        _send(msg.sender, payout);
    }

    // ------------------------------------------------------------------ revenue

    /// @notice Everything `who` can withdraw: settled credit plus their unsettled crew share.
    function withdrawable(address who) public view returns (uint256) {
        return credit[who] + _pending(who);
    }

    function withdraw() external nonReentrant {
        Member storage m = _member[msg.sender];
        uint256 value = withdrawable(msg.sender);
        if (value == 0) revert NothingToWithdraw();
        if (m.crewId != 0) m.debt = _crews[m.crewId].accPerMember;
        credit[msg.sender] = 0;
        emit Withdrawn(msg.sender, value);
        _send(msg.sender, value);
    }

    /// @notice The treasury's only power is naming its successor.
    function proposeTreasury(address next) external {
        if (msg.sender != treasury) revert NotYours();
        pendingTreasury = next;
    }

    function acceptTreasury() external {
        if (msg.sender != pendingTreasury) revert NotYours();
        treasury = msg.sender;
        pendingTreasury = address(0);
        emit TreasuryChanged(msg.sender);
    }

    // ------------------------------------------------------------------ pledges

    /// @notice Count a Uniswap position you own towards your crew. The NFT never moves and needs no
    ///         approval. A pledge is a label, not a lock.
    function pledge(uint8 venue, uint256 tokenId) external {
        uint256 crewId = _member[msg.sender].crewId;
        if (crewId == 0) revert NotInCrew();
        if (_ownerOf(venue, tokenId) != msg.sender) revert NotYours();
        bytes32 key = positionKey(venue, tokenId);
        address previous = pledgedBy[key];
        if (previous == msg.sender) revert AlreadyPledged();
        if (previous != address(0)) _dropPledge(previous, venue, tokenId);
        if (_pledges[msg.sender].length >= MAX_PLEDGES) revert TooManyPledges();

        pledgedBy[key] = msg.sender;
        _pledges[msg.sender].push(Pledge({venue: venue, time: uint40(block.timestamp), tokenId: tokenId}));
        emit Pledged(crewId, msg.sender, venue, tokenId);
    }

    /// @notice Withdraw your pledge, or clear anyone's pledge of a position they no longer own.
    function unpledge(uint8 venue, uint256 tokenId) external {
        address who = pledgedBy[positionKey(venue, tokenId)];
        if (who == address(0)) revert NotYours();
        if (who != msg.sender && _ownerOf(venue, tokenId) == who) revert NotYours();
        _dropPledge(who, venue, tokenId);
    }

    function positionKey(uint8 venue, uint256 tokenId) public pure returns (bytes32) {
        return keccak256(abi.encode(venue, tokenId));
    }

    // --------------------------------------------------------------------- log

    /// @notice Write to a crew's log. Open to its members and to anyone holding a pass.
    function post(uint256 crewId, string calldata text) external {
        _crew(crewId);
        if (_member[msg.sender].crewId != crewId && passes[crewId][msg.sender] == 0) revert NotEnoughPasses();
        if (block.timestamp < lastPostAt[msg.sender] + POST_COOLDOWN) revert TooSoon();
        _checkText(text, 1, MAX_POST_BYTES);
        lastPostAt[msg.sender] = block.timestamp;
        _posts[crewId].push(Post({author: msg.sender, time: uint40(block.timestamp), text: text}));
        emit Posted(crewId, msg.sender, text);
    }

    // -------------------------------------------------------------------- views

    struct CrewView {
        uint256 id;
        address captain;
        uint256 foundedAt;
        uint256 members;
        uint256 supply;
        uint256 holders;
        uint256 feesEarned;
        uint256 volume;
        uint256 posts;
        uint256 trades;
        string name;
        string motto;
    }

    struct MemberView {
        address who;
        uint256 joinedAt;
        uint256 passes;
        uint256 pending;
    }

    struct PledgeView {
        address who;
        uint8 venue;
        uint256 time;
        uint256 tokenId;
    }

    struct AccountView {
        uint256 crewId;
        uint256 withdrawable;
        uint256 lastPostAt;
        Pledge[] pledges;
    }

    function crewCount() public view returns (uint256) {
        return _crews.length - 1;
    }

    function tradeCount() external view returns (uint256) {
        return _trades.length;
    }

    function getCrew(uint256 crewId) public view returns (CrewView memory) {
        Crew storage c = _crew(crewId);
        return CrewView({
            id: crewId,
            captain: c.captain,
            foundedAt: c.foundedAt,
            members: c.members.length,
            supply: c.supply,
            holders: c.holders,
            feesEarned: c.feesEarned,
            volume: c.volume,
            posts: _posts[crewId].length,
            trades: _crewTrades[crewId].length,
            name: c.name,
            motto: c.motto
        });
    }

    /// @notice Crews in id order, starting at `from` (the first crew is 1).
    function getCrews(uint256 from, uint256 count) external view returns (CrewView[] memory out) {
        if (from == 0) from = 1;
        uint256 n = _window(_crews.length, from, count);
        out = new CrewView[](n);
        for (uint256 i; i < n; ++i) out[i] = getCrew(from + i);
    }

    function getMembers(uint256 crewId) external view returns (MemberView[] memory out) {
        address[] storage list = _crew(crewId).members;
        out = new MemberView[](list.length);
        for (uint256 i; i < out.length; ++i) {
            address who = list[i];
            out[i] = MemberView({
                who: who, joinedAt: _member[who].joinedAt, passes: passes[crewId][who], pending: _pending(who)
            });
        }
    }

    function getPledges(uint256 crewId) external view returns (PledgeView[] memory out) {
        address[] storage list = _crew(crewId).members;
        uint256 total;
        for (uint256 i; i < list.length; ++i) total += _pledges[list[i]].length;
        out = new PledgeView[](total);
        uint256 k;
        for (uint256 i; i < list.length; ++i) {
            Pledge[] storage ps = _pledges[list[i]];
            for (uint256 j; j < ps.length; ++j) {
                out[k++] = PledgeView({who: list[i], venue: ps[j].venue, time: ps[j].time, tokenId: ps[j].tokenId});
            }
        }
    }

    function getPosts(uint256 crewId, uint256 from, uint256 count) external view returns (Post[] memory out) {
        Post[] storage list = _posts[crewId];
        out = new Post[](_window(list.length, from, count));
        for (uint256 i; i < out.length; ++i) out[i] = list[from + i];
    }

    function getTrades(uint256 from, uint256 count) external view returns (Trade[] memory out) {
        out = new Trade[](_window(_trades.length, from, count));
        for (uint256 i; i < out.length; ++i) out[i] = _trades[from + i];
    }

    function getCrewTrades(uint256 crewId, uint256 from, uint256 count) external view returns (Trade[] memory out) {
        uint32[] storage list = _crewTrades[crewId];
        out = new Trade[](_window(list.length, from, count));
        for (uint256 i; i < out.length; ++i) out[i] = _trades[list[from + i]];
    }

    function getAccount(address who) external view returns (AccountView memory) {
        return AccountView({
            crewId: _member[who].crewId,
            withdrawable: withdrawable(who),
            lastPostAt: lastPostAt[who],
            pledges: _pledges[who]
        });
    }

    // ---------------------------------------------------------------- internals

    function _crew(uint256 crewId) private view returns (Crew storage) {
        if (crewId == 0 || crewId >= _crews.length) revert NoSuchCrew();
        return _crews[crewId];
    }

    function _asCaptain() private view returns (uint256 crewId, Crew storage c) {
        crewId = _member[msg.sender].crewId;
        if (crewId == 0) revert NotInCrew();
        c = _crews[crewId];
        if (c.captain != msg.sender) revert NotCaptain();
    }

    /// @dev A crew with nobody in it has no one to pay, so its share is waived, not redirected.
    function _fees(Crew storage c, uint256 gross) private view returns (uint256 crewFee, uint256 protocolFee) {
        crewFee = c.members.length == 0 ? 0 : (gross * CREW_FEE_BPS) / 10_000;
        protocolFee = (gross * PROTOCOL_FEE_BPS) / 10_000;
    }

    function _book(
        uint256 crewId,
        Crew storage c,
        bool isBuy,
        uint256 amount,
        uint256 gross,
        uint256 crewFee,
        uint256 protocolFee
    ) private {
        if (crewFee != 0) {
            uint256 pot = crewFee + c.carry;
            uint256 n = c.members.length;
            uint256 share = pot / n;
            c.accPerMember += share;
            c.carry = pot - share * n;
            c.feesEarned += uint128(crewFee);
        }
        credit[treasury] += protocolFee;
        c.volume += uint128(gross);

        uint256 supplyAfter = c.supply;
        _crewTrades[crewId].push(uint32(_trades.length));
        _trades.push(
            Trade({
                trader: msg.sender,
                time: uint40(block.timestamp),
                crewId: uint32(crewId),
                isBuy: isBuy,
                amount: uint32(amount),
                supplyAfter: uint32(supplyAfter),
                value: uint128(gross)
            })
        );
        emit PassTrade(crewId, msg.sender, isBuy, amount, gross, supplyAfter);
    }

    function _pending(address who) private view returns (uint256) {
        Member storage m = _member[who];
        if (m.crewId == 0) return 0;
        return _crews[m.crewId].accPerMember - m.debt;
    }

    function _addMember(uint256 crewId, Crew storage c, address who) private {
        if (c.members.length >= MAX_MEMBERS) revert CrewFull();
        _member[who] = Member({
            crewId: uint32(crewId),
            index: uint32(c.members.length),
            joinedAt: uint40(block.timestamp),
            debt: c.accPerMember
        });
        c.members.push(who);
        emit MemberJoined(crewId, who);
    }

    function _dropMember(uint256 crewId, Crew storage c, address who) private {
        credit[who] += _pending(who);

        Pledge[] storage ps = _pledges[who];
        for (uint256 i = ps.length; i > 0; --i) {
            Pledge memory p = ps[i - 1];
            delete pledgedBy[positionKey(p.venue, p.tokenId)];
            ps.pop();
            emit Unpledged(crewId, who, p.venue, p.tokenId);
        }

        uint256 index = _member[who].index;
        uint256 last = c.members.length - 1;
        if (index != last) {
            address moved = c.members[last];
            c.members[index] = moved;
            _member[moved].index = uint32(index);
        }
        c.members.pop();
        delete _member[who];
        emit MemberLeft(crewId, who);
    }

    function _dropPledge(address who, uint8 venue, uint256 tokenId) private {
        Pledge[] storage ps = _pledges[who];
        uint256 n = ps.length;
        for (uint256 i; i < n; ++i) {
            if (ps[i].tokenId == tokenId && ps[i].venue == venue) {
                if (i != n - 1) ps[i] = ps[n - 1];
                ps.pop();
                break;
            }
        }
        delete pledgedBy[positionKey(venue, tokenId)];
        emit Unpledged(_member[who].crewId, who, venue, tokenId);
    }

    /// @dev Zero when the position was burned: both position managers revert on a missing id.
    function _ownerOf(uint8 venue, uint256 tokenId) private view returns (address) {
        IOwnerOf manager;
        if (venue == VENUE_V3) manager = v3Positions;
        else if (venue == VENUE_V4) manager = v4Positions;
        else revert BadVenue();
        try manager.ownerOf(tokenId) returns (address who) {
            return who;
        } catch {
            return address(0);
        }
    }

    function _window(uint256 length, uint256 from, uint256 count) private pure returns (uint256) {
        if (from >= length) return 0;
        uint256 left = length - from;
        return count < left ? count : left;
    }

    /// @dev Names are 3-24 bytes of [A-Za-z0-9 ._-], unique ignoring case, with no edge or double
    ///      spaces. That rules out look-alike and invisible-character copies of another crew.
    function _nameKey(string calldata name) private pure returns (bytes32) {
        bytes memory b = bytes(name);
        if (b.length < 3 || b.length > 24) revert BadName();
        bool lastSpace = true;
        for (uint256 i; i < b.length; ++i) {
            bytes1 ch = b[i];
            bool space = ch == 0x20;
            if (space && lastSpace) revert BadName();
            lastSpace = space;
            if (ch >= 0x41 && ch <= 0x5A) b[i] = bytes1(uint8(ch) + 32);
            else if (
                !(space || (ch >= 0x61 && ch <= 0x7A) || (ch >= 0x30 && ch <= 0x39) || ch == 0x2E || ch == 0x5F
                        || ch == 0x2D)
            ) revert BadName();
        }
        if (lastSpace) revert BadName();
        return keccak256(b);
    }

    function _checkText(string calldata text, uint256 min, uint256 max) private pure {
        bytes calldata b = bytes(text);
        if (b.length < min || b.length > max) revert BadText();
        for (uint256 i; i < b.length; ++i) {
            if (uint8(b[i]) < 0x20 || uint8(b[i]) == 0x7F) revert BadText();
        }
    }

    function _send(address to, uint256 value) private {
        (bool ok,) = to.call{value: value}("");
        if (!ok) revert TransferFailed();
    }
}
