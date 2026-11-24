// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {TidewireRouter} from "../TidewireRouter.sol";

/// @notice TEST ONLY. A malicious ERC-20 that re-enters the router from inside `transferFrom`,
///         used to prove the router's ReentrancyGuard blocks it. NEVER deploy outside tests.
contract ReentrantToken is ERC20 {
    enum Attack {
        None,
        Pay,
        Payout,
        Batch
    }

    TidewireRouter public router;
    Attack public attack;

    constructor() ERC20("Reentrant Test Token", "RENT") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    /// @dev Arms a single re-entrant call for the next `transferFrom`.
    function arm(TidewireRouter router_, Attack attack_) external {
        router = router_;
        attack = attack_;
    }

    function transferFrom(address from, address to, uint256 amount) public override returns (bool) {
        Attack a = attack;
        attack = Attack.None; // one shot: the inner call must fail on the guard, not on recursion depth

        if (a == Attack.Pay) {
            router.pay(bytes32(uint256(1)), address(this), to, 1);
        } else if (a == Attack.Payout) {
            router.payout(bytes32(uint256(2)), address(this), to, 1);
        } else if (a == Attack.Batch) {
            bytes32[] memory refs = new bytes32[](1);
            address[] memory recipients = new address[](1);
            uint256[] memory amounts = new uint256[](1);
            refs[0] = bytes32(uint256(3));
            recipients[0] = to;
            amounts[0] = 1;
            router.batchPayout(bytes32(uint256(4)), address(this), refs, recipients, amounts);
        }
        return super.transferFrom(from, to, amount);
    }
}
