// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IPonsCurve {
    function graduated() external view returns (bool);
    function sweepFees(uint256 minBuybackTokensOut) external;
}

interface IPonsFeeEscrow {
    function balanceOf(address recipient) external view returns (uint256);
    function claim() external returns (uint256 amount);
}

interface IVairaStake {
    function fund() external payable;
}

/// @title Volvaira fee splitter: routes $VAIRA creator fees, 10% to stakers, 90% to the owner.
/// @notice This contract is the coin's Pons V2 creator-fee recipient. Anyone may call `harvest()`: it sweeps the
///   curve's creator tax into the fee escrow (before graduation), claims the escrow, then splits every new wei:
///   STAKE_BPS to the VairaStake contract (via `fund()`), the rest to the owner wallet.
/// Trust model:
///   - No admin, no upgrade, no privileged function. Every address and the split are fixed at deploy.
///   - A stake share below the stake contract's MIN_FUND stays here and joins the next harvest.
///   - A failed transfer leaves that share owed (`stakeOwed` / `ownerOwed`); `flush()` retries. One side failing
///     never blocks the other.
contract VairaFeeSplitter is ReentrancyGuard {
    uint256 public constant STAKE_BPS = 1000; // 10%
    uint256 public constant MIN_FUND = 1e13;  // VairaStake.MIN_FUND: smaller fundings revert there

    IPonsCurve public immutable curve;
    IPonsFeeEscrow public immutable escrow;
    IVairaStake public immutable stake;
    address public immutable owner;

    /// @dev ETH here that already belongs to one side and has not left yet. balance - both = new fees.
    uint256 public stakeOwed;
    uint256 public ownerOwed;

    uint256 public totalHarvested;
    uint256 public totalToStake;
    uint256 public totalToOwner;

    event Harvested(address indexed caller, uint256 amount, uint256 toStake, uint256 toOwner);
    event StakeFunded(uint256 amount);
    event OwnerPaid(uint256 amount);
    event TransferDeferred(address indexed to, uint256 amount);

    constructor(address curve_, address escrow_, address stake_, address owner_) {
        require(curve_.code.length > 0 && escrow_.code.length > 0 && stake_.code.length > 0, "code");
        require(owner_ != address(0), "owner");
        curve = IPonsCurve(curve_);
        escrow = IPonsFeeEscrow(escrow_);
        stake = IVairaStake(stake_);
        owner = owner_;
    }

    /// @notice The escrow pays fees here. Anything sent directly is split on the next harvest.
    receive() external payable {}

    // ---------- views ----------

    /// @notice ETH here plus ETH claimable from the escrow (includes shares still owed from earlier harvests).
    function pending() external view returns (uint256) {
        return address(this).balance + escrow.balanceOf(address(this));
    }

    // ---------- fees ----------

    /// @notice Pull the creator fees and split them. Callable by anyone, any time.
    function harvest() external nonReentrant {
        // Before graduation the fees sit on the curve; only the fee recipient (this contract) may sweep them.
        if (!_graduated()) {
            try curve.sweepFees(0) {} catch {}
        }
        if (_escrowBalance() > 0) {
            try escrow.claim() {} catch {}
        }

        uint256 bal = address(this).balance;
        uint256 liab = stakeOwed + ownerOwed;
        uint256 amount = bal > liab ? bal - liab : 0;
        if (amount > 0) {
            uint256 toStake = amount * STAKE_BPS / 10_000;
            uint256 toOwner = amount - toStake;
            stakeOwed += toStake;
            ownerOwed += toOwner;
            totalHarvested += amount;
            emit Harvested(msg.sender, amount, toStake, toOwner);
        }
        _payStake();
        _payOwner();
    }

    /// @notice Retry whatever is still owed to either side. Anyone may call; ETH only goes to `stake` / `owner`.
    function flush() external nonReentrant {
        _payStake();
        _payOwner();
    }

    // ---------- internals ----------

    function _graduated() private view returns (bool g) {
        try curve.graduated() returns (bool v) { g = v; } catch { g = true; }
    }

    function _escrowBalance() private view returns (uint256 b) {
        try escrow.balanceOf(address(this)) returns (uint256 v) { b = v; } catch {}
    }

    function _payStake() private {
        uint256 amt = stakeOwed;
        if (amt < MIN_FUND) return; // dust: keep it for the next harvest
        stakeOwed = 0;
        try stake.fund{value: amt}() {
            totalToStake += amt;
            emit StakeFunded(amt);
        } catch {
            stakeOwed = amt;
            emit TransferDeferred(address(stake), amt);
        }
    }

    function _payOwner() private {
        uint256 amt = ownerOwed;
        if (amt == 0) return;
        ownerOwed = 0;
        (bool ok,) = payable(owner).call{value: amt}("");
        if (ok) {
            totalToOwner += amt;
            emit OwnerPaid(amt);
        } else {
            ownerOwed = amt;
            emit TransferDeferred(owner, amt);
        }
    }
}
