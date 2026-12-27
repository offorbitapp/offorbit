// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title A coin launched on OFFORBIT
/// @notice Fixed supply, minted once in the constructor. No owner, no mint, no transfer fee, no
///         pause, no blocklist, no upgrade path.
contract OffOrbitCoin is ERC20 {
    constructor(string memory name_, string memory symbol_, uint256 supply_, address to) ERC20(name_, symbol_) {
        _mint(to, supply_);
    }
}
