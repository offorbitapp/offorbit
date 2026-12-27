// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {OffOrbitCrews} from "../src/OffOrbitCrews.sol";
import {OffOrbitLaunch} from "../src/OffOrbitLaunch.sol";

/// Deploys both contracts from the broadcasting wallet, which also becomes the first treasury.
contract Deploy is Script {
    address constant V3_POSITIONS = 0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3;
    address constant V4_POSITIONS = 0x58daec3116aae6D93017bAAea7749052E8a04fA7;

    function run() external {
        require(block.chainid == 4663, "wrong chain");
        require(V3_POSITIONS.code.length != 0 && V4_POSITIONS.code.length != 0, "uniswap missing");
        vm.startBroadcast();
        OffOrbitCrews crews = new OffOrbitCrews(V3_POSITIONS, V4_POSITIONS, msg.sender);
        OffOrbitLaunch pad = new OffOrbitLaunch(V3_POSITIONS);
        vm.stopBroadcast();
        require(address(crews.v3Positions()) == V3_POSITIONS && crews.treasury() == msg.sender, "crews misconfigured");
        require(address(pad.positions()) == V3_POSITIONS && address(pad.weth()) != address(0), "launch misconfigured");
        console2.log("CREWS", address(crews));
        console2.log("LAUNCH", address(pad));
    }
}
