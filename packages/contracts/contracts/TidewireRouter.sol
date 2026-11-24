// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Tidewire settlement router (QIE Blockchain)
/// @notice Non-custodial: every function moves tokens directly from the caller to the
///         beneficiary (and the fee to the fee recipient) in the same transaction. The
///         router never holds a balance between transactions.
/// @dev    Off-chain records are linked to on-chain settlement through `ref` (bytes32).
///         Replay protection is keyed on (ref, beneficiary, token, amount[, sender]) so a
///         front-runner who copies a ref with different parameters cannot block the
///         legitimate payment, and an identical payment can never be executed twice.
contract TidewireRouter is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint16 public constant MAX_FEE_BPS = 100; // hard cap: 1.00%
    uint16 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant MAX_BATCH_SIZE = 200;

    /// @notice Fee on merchant collections (invoices, payment links), in basis points.
    uint16 public collectionFeeBps;
    /// @notice Fee on business payouts, in basis points.
    uint16 public payoutFeeBps;
    address public feeRecipient;

    mapping(address token => bool allowed) public allowedTokens;
    mapping(bytes32 key => bool used) public usedKeys;

    event PaymentSettled(
        bytes32 indexed ref,
        address indexed payer,
        address indexed merchant,
        address token,
        uint256 amount,
        uint256 fee
    );
    event PayoutSettled(
        bytes32 indexed ref,
        address indexed sender,
        address indexed recipient,
        address token,
        uint256 amount,
        uint256 fee,
        bytes32 batchRef
    );
    event BatchSettled(
        bytes32 indexed batchRef, address indexed sender, address token, uint256 totalAmount, uint256 totalFee, uint256 count
    );
    event TokenAllowed(address indexed token, bool allowed);
    event FeesUpdated(uint16 collectionFeeBps, uint16 payoutFeeBps);
    event FeeRecipientUpdated(address indexed feeRecipient);
    event TokensRescued(address indexed token, address indexed to, uint256 amount);

    error TokenNotAllowed(address token);
    error ZeroAddress();
    error ZeroAmount();
    error ZeroRef();
    error AlreadySettled(bytes32 ref);
    error FeeTooHigh(uint16 bps);
    error LengthMismatch();
    error BatchTooLarge(uint256 size);
    error EmptyBatch();

    constructor(address initialOwner, address initialFeeRecipient, uint16 initialCollectionFeeBps, uint16 initialPayoutFeeBps)
        Ownable(initialOwner)
    {
        if (initialFeeRecipient == address(0)) revert ZeroAddress();
        _setFees(initialCollectionFeeBps, initialPayoutFeeBps);
        feeRecipient = initialFeeRecipient;
        emit FeeRecipientUpdated(initialFeeRecipient);
    }

    // ---------------------------------------------------------------------
    // Payments
    // ---------------------------------------------------------------------

    /// @notice Pay a merchant (invoice or payment link). Caller must approve `amount` first.
    function pay(bytes32 ref, address token, address merchant, uint256 amount) external nonReentrant whenNotPaused {
        _validate(ref, token, merchant, amount);
        _consume(keccak256(abi.encode("PAY", ref, merchant, token, amount)), ref);

        uint256 fee = _fee(amount, collectionFeeBps);
        IERC20(token).safeTransferFrom(msg.sender, merchant, amount - fee);
        if (fee > 0) IERC20(token).safeTransferFrom(msg.sender, feeRecipient, fee);

        emit PaymentSettled(ref, msg.sender, merchant, token, amount, fee);
    }

    /// @notice Business pays a single recipient. Recipient receives `amount`; the fee is charged on top.
    function payout(bytes32 ref, address token, address recipient, uint256 amount) external nonReentrant whenNotPaused {
        _validate(ref, token, recipient, amount);
        _consume(keccak256(abi.encode("PAYOUT", ref, msg.sender, recipient, token, amount)), ref);

        uint256 fee = _fee(amount, payoutFeeBps);
        IERC20(token).safeTransferFrom(msg.sender, recipient, amount);
        if (fee > 0) IERC20(token).safeTransferFrom(msg.sender, feeRecipient, fee);

        emit PayoutSettled(ref, msg.sender, recipient, token, amount, fee, bytes32(0));
    }

    /// @notice Business pays many recipients in one transaction. All-or-nothing.
    function batchPayout(
        bytes32 batchRef,
        address token,
        bytes32[] calldata refs,
        address[] calldata recipients,
        uint256[] calldata amounts
    ) external nonReentrant whenNotPaused {
        uint256 n = recipients.length;
        if (n == 0) revert EmptyBatch();
        if (n > MAX_BATCH_SIZE) revert BatchTooLarge(n);
        if (refs.length != n || amounts.length != n) revert LengthMismatch();
        if (batchRef == bytes32(0)) revert ZeroRef();
        if (!allowedTokens[token]) revert TokenNotAllowed(token);
        _consume(keccak256(abi.encode("BATCH", batchRef, msg.sender, token)), batchRef);

        uint256 total;
        uint256 totalFee;
        for (uint256 i; i < n; ++i) {
            totalFee += _batchLine(batchRef, token, refs[i], recipients[i], amounts[i]);
            total += amounts[i];
        }
        if (totalFee > 0) IERC20(token).safeTransferFrom(msg.sender, feeRecipient, totalFee);

        emit BatchSettled(batchRef, msg.sender, token, total, totalFee, n);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function quoteCollection(uint256 amount) external view returns (uint256 fee, uint256 merchantReceives) {
        fee = _fee(amount, collectionFeeBps);
        merchantReceives = amount - fee;
    }

    function quotePayout(uint256 amount) external view returns (uint256 fee, uint256 senderPays) {
        fee = _fee(amount, payoutFeeBps);
        senderPays = amount + fee;
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    function setTokenAllowed(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        allowedTokens[token] = allowed;
        emit TokenAllowed(token, allowed);
    }

    function setFees(uint16 newCollectionFeeBps, uint16 newPayoutFeeBps) external onlyOwner {
        _setFees(newCollectionFeeBps, newPayoutFeeBps);
    }

    function setFeeRecipient(address newRecipient) external onlyOwner {
        if (newRecipient == address(0)) revert ZeroAddress();
        feeRecipient = newRecipient;
        emit FeeRecipientUpdated(newRecipient);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Recover tokens sent to the router by mistake. The router holds no user funds by design.
    function rescueTokens(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        IERC20(token).safeTransfer(to, amount);
        emit TokensRescued(token, to, amount);
    }

    // ---------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------

    function _validate(bytes32 ref, address token, address beneficiary, uint256 amount) private view {
        if (ref == bytes32(0)) revert ZeroRef();
        if (!allowedTokens[token]) revert TokenNotAllowed(token);
        if (beneficiary == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
    }

    function _batchLine(bytes32 batchRef, address token, bytes32 ref, address recipient, uint256 amount)
        private
        returns (uint256 fee)
    {
        _validate(ref, token, recipient, amount);
        _consume(keccak256(abi.encode("PAYOUT", ref, msg.sender, recipient, token, amount)), ref);
        fee = _fee(amount, payoutFeeBps);
        IERC20(token).safeTransferFrom(msg.sender, recipient, amount);
        emit PayoutSettled(ref, msg.sender, recipient, token, amount, fee, batchRef);
    }

    function _consume(bytes32 key, bytes32 ref) private {
        if (usedKeys[key]) revert AlreadySettled(ref);
        usedKeys[key] = true;
    }

    function _fee(uint256 amount, uint16 bps) private pure returns (uint256) {
        return (amount * bps) / BPS_DENOMINATOR; // rounds down in the payer's favour
    }

    function _setFees(uint16 c, uint16 p) private {
        if (c > MAX_FEE_BPS) revert FeeTooHigh(c);
        if (p > MAX_FEE_BPS) revert FeeTooHigh(p);
        collectionFeeBps = c;
        payoutFeeBps = p;
        emit FeesUpdated(c, p);
    }
}