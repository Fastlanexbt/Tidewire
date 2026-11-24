// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Test/development stand-in for QUSDC (6 decimals). NEVER deploy to mainnet.
contract MockUSDC is ERC20 {
    constructor() ERC20("Mock QUSDC", "mQUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @dev Open mint: test networks only.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}