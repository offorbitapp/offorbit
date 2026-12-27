// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {OffOrbitCrews} from "../src/OffOrbitCrews.sol";

/// Opens crews that nobody leads yet. The signing wallet founds each one and leaves it at once, so it is a
/// member of none. Anyone who buys a pass can then take command. Every motto says who opened the crew.
/// Names already taken are skipped, so running it again finishes a run that stopped half way.
contract OpenCrews is Script {
    string constant SIGNED = " Opened by OFFORBIT for anyone to lead.";

    function run(address where) external {
        require(block.chainid == 4663, "wrong chain");
        OffOrbitCrews crews = OffOrbitCrews(where);
        require(where.code.length != 0, "no crews contract");
        require(crews.getAccount(msg.sender).crewId == 0, "this wallet is in a crew: leave it first");

        string[2][30] memory list = [
            ["Sherwood Degens", "We read the whitepaper to the trees."],
            ["Merry Memes", "Take from the spread, give to the bags."],
            ["Friar Stuck", "Bought the top. Praying since."],
            ["Little John Long", "Not little. Not flat."],
            ["Maid Margin", "She was called. She did not answer."],
            ["Sheriff of Rugingham", "Arrests rugs on sight."],
            ["Feather Hands", "We sell at plus two percent."],
            ["Robbin The Dip", "Every dip is ours by right."],
            ["Green Candle Archers", "One arrow, one wick."],
            ["Arrow To The Moon", "Aim high, check the range."],
            ["Quiver Of Calls", "Thirty arrows, all expiring Friday."],
            ["Tax The Whales", "Whales pay fees. Fees pay the crew."],
            ["Fee Bandits", "One basis point at a time."],
            ["Loot And LP", "Loot first, liquidity second."],
            ["Bow And Yield", "Draw, hold, collect."],
            ["Cat In The Hood", "Nine lives, eight liquidations."],
            ["Hooded Frogs", "Ribbit on robbery."],
            ["Hood Rich Raccoons", "We found this liquidity in a bin."],
            ["Outlaw Pips", "Small moves, wanted posters."],
            ["Stonk Forest", "Trees do not grow to the sky. We checked."],
            ["Wen Sherwood", "Soon, said the forest."],
            ["Bullseye Or Bust", "No middle ring."],
            ["Longbow Longs", "Long range, long only."],
            ["Shortbow Shorts", "Somebody has to."],
            ["Zero Commission Zoo", "The animals run the desk."],
            ["Confetti Club", "We miss the confetti."],
            ["Tights And Candles", "Dressed for volatility."],
            ["Nottingham Nights", "The market never sleeps, so neither do we."],
            ["Basis Point Bards", "We sing about very small numbers."],
            ["Golden Arrow Gang", "Won it fair. Mostly."]
        ];

        uint256 opened;
        vm.startBroadcast();
        for (uint256 i; i < list.length; ++i) {
            if (crews.crewIdByNameKey(keccak256(bytes(vm.toLowercase(list[i][0])))) != 0) continue;
            crews.found(list[i][0], string.concat(list[i][1], SIGNED));
            crews.leave();
            ++opened;
        }
        vm.stopBroadcast();
        console2.log("OPENED", opened);
    }
}
