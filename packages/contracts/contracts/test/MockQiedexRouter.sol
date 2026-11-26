// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Test/development stand-in for the QIEDEX router + its QIE/QUSDC pair (a Uniswap V2-style constant-product
///         pool with the 0.3% LP fee). It implements only what "Pay with QIE" uses: `getAmountsIn` and
///         `swapETHForExactTokens`. The formulas and the error strings follow Uniswap V2. NEVER deploy to mainnet.
contract MockQiedexRouter {
    IERC20 public immutable token;
    uint256 public reserveQie;
    uint256 public reserveToken;

    constructor(address token_) {
        token = IERC20(token_);
    }

    /// @notice Seeds (or tops up) the pool: send QIE with the call; the token is pulled from the caller.
    function addLiquidity(uint256 tokenAmount) external payable {
        require(token.transferFrom(msg.sender, address(this), tokenAmount), "TRANSFER_FAILED");
        reserveQie += msg.value;
        reserveToken += tokenAmount;
    }

    /// @dev Uniswap V2 getAmountIn: how much QIE buys exactly `amountOut` tokens.
    function getAmountIn(uint256 amountOut) public view returns (uint256) {
        require(amountOut > 0, "INSUFFICIENT_OUTPUT_AMOUNT");
        require(reserveQie > 0 && reserveToken > amountOut, "INSUFFICIENT_LIQUIDITY");
        return (reserveQie * amountOut * 1000) / ((reserveToken - amountOut) * 997) + 1;
    }

    function getAmountsIn(uint256 amountOut, address[] calldata path) external view returns (uint256[] memory amounts) {
        require(path.length == 2, "INVALID_PATH");
        amounts = new uint256[](2);
        amounts[0] = getAmountIn(amountOut);
        amounts[1] = amountOut;
    }

    /// @notice Buys EXACTLY `amountOut` tokens for at most `msg.value` QIE; the unspent QIE is refunded to the sender.
    function swapETHForExactTokens(uint256 amountOut, address[] calldata path, address to, uint256 deadline)
        external
        payable
        returns (uint256[] memory amounts)
    {
        require(block.timestamp <= deadline, "EXPIRED");
        require(path.length == 2 && path[1] == address(token), "INVALID_PATH");
        uint256 amountIn = getAmountIn(amountOut);
        require(msg.value >= amountIn, "EXCESSIVE_INPUT_AMOUNT");
        reserveQie += amountIn;
        reserveToken -= amountOut;
        require(token.transfer(to, amountOut), "TRANSFER_FAILED");
        if (msg.value > amountIn) {
            (bool ok,) = msg.sender.call{value: msg.value - amountIn}("");
            require(ok, "REFUND_FAILED");
        }
        amounts = new uint256[](2);
        amounts[0] = amountIn;
        amounts[1] = amountOut;
    }
}
