// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Volvaira stake: stake $VAIRA, collect the premium in ETH.
/// @notice Stakers' ETH is funded by hand from the coin's creator fees: anyone may send ETH with `fund()` (or a plain
///   transfer). Every wei sent is for stakers only and is streamed to them pro rata to stake over the next STREAM
///   seconds (what is left of a running stream is rolled into the new one).
/// Trust model:
///   - No admin: no pause, no upgrade, no proxy, nobody but stakers can take funded ETH out.
///   - Deployed after launch with the coin address fixed in the constructor. No privileged function at all.
///   - Nobody can move staked tokens except the staker. Withdraw any time, no lock.
///   - Stakers accrue only while at least `minTotalStake` is staked. ETH funded or streamed while the total is below
///     that waits in `queued` and joins the next stream once the threshold is crossed again. If staking never reaches
///     the threshold again, queued ETH stays in the contract (no admin can move it).
///   - Fundings below MIN_FUND revert, so dust calls cannot keep stretching a stream.
///   - Nothing is promised: stakers earn only what is actually funded.
contract VairaStake is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant STREAM = 1 hours;
    uint256 public constant MIN_FUND = 1e13; // 0.00001 ETH: dust fundings cannot keep stretching a stream
    uint256 private constant ACC = 1e36;

    IERC20 public immutable token; // $VAIRA
    uint256 public immutable minTotalStake;

    uint256 public totalStaked;
    mapping(address => uint256) public stakedOf;

    uint256 public rewardRate;   // ETH per second, scaled by ACC
    uint256 public periodFinish;
    uint256 public lastUpdate;
    uint256 public accPerToken;
    uint256 public queued;       // funded ETH waiting for enough stake
    mapping(address => uint256) public paidPerToken;
    mapping(address => uint256) public owed;

    uint256 public stakerPot;          // funded ETH not yet paid out
    uint256 public totalFunded;
    uint256 public totalPaidToStakers;
    uint256 public fundings;
    uint256 public lastFundedAt;

    event Funded(address indexed from, uint256 amount);
    event Staked(address indexed user, uint256 amount);
    event Withdrawn(address indexed user, uint256 amount);
    event Claimed(address indexed user, uint256 amount);

    error ZeroAmount();
    error TransferFailed();

    constructor(address token_, uint256 minTotalStake_) {
        require(token_.code.length > 0, "token");
        token = IERC20(token_);
        minTotalStake = minTotalStake_;
    }

    receive() external payable {
        _fund();
    }

    function fund() external payable {
        _fund();
    }

    // ---------- views ----------

    function accPerTokenNow() public view returns (uint256) {
        uint256 t = _lastApplicable();
        if (!_live() || t <= lastUpdate) return accPerToken;
        return accPerToken + (t - lastUpdate) * rewardRate / totalStaked;
    }

    function earned(address user) public view returns (uint256) {
        return owed[user] + stakedOf[user] * (accPerTokenNow() - paidPerToken[user]) / ACC;
    }

    function streaming() external view returns (bool) {
        return block.timestamp < periodFinish && _live();
    }

    // ---------- staking ----------

    function stake(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        _update(msg.sender);
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        uint256 got = token.balanceOf(address(this)) - before;
        if (got == 0) revert ZeroAmount();
        uint256 prev = totalStaked;
        stakedOf[msg.sender] += got;
        totalStaked = prev + got;
        if (totalStaked >= minTotalStake && (prev < minTotalStake || prev == 0) && queued > 0) _notify(0);
        emit Staked(msg.sender, got);
    }

    function withdraw(uint256 amount) public nonReentrant {
        if (amount == 0 || amount > stakedOf[msg.sender]) revert ZeroAmount();
        _update(msg.sender);
        stakedOf[msg.sender] -= amount;
        totalStaked -= amount;
        token.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    function claim() public nonReentrant {
        _update(msg.sender);
        uint256 amt = owed[msg.sender];
        if (amt > stakerPot) amt = stakerPot; // rounding guard
        if (amt == 0) return;
        owed[msg.sender] -= amt;
        stakerPot -= amt;
        totalPaidToStakers += amt;
        (bool ok,) = payable(msg.sender).call{value: amt}("");
        if (!ok) revert TransferFailed();
        emit Claimed(msg.sender, amt);
    }

    function exit() external {
        uint256 s = stakedOf[msg.sender];
        if (s > 0) withdraw(s);
        claim();
    }

    // ---------- internals ----------

    function _fund() private nonReentrant {
        if (msg.value < MIN_FUND) revert ZeroAmount();
        _update(address(0));
        stakerPot += msg.value;
        totalFunded += msg.value;
        fundings += 1;
        lastFundedAt = block.timestamp;
        if (!_live()) queued += msg.value;
        else _notify(msg.value);
        emit Funded(msg.sender, msg.value);
    }

    /// @dev Stakers accrue only while at least minTotalStake (and more than zero) is staked.
    function _live() private view returns (bool) {
        return totalStaked > 0 && totalStaked >= minTotalStake;
    }

    function _lastApplicable() private view returns (uint256) {
        return block.timestamp < periodFinish ? block.timestamp : periodFinish;
    }

    function _update(address user) private {
        uint256 t = _lastApplicable();
        if (t > lastUpdate) {
            uint256 accrued = (t - lastUpdate) * rewardRate; // scaled by ACC
            if (!_live()) queued += accrued / ACC;           // below the threshold: keep it for the next stream
            else accPerToken += accrued / totalStaked;
            lastUpdate = t;
        }
        if (user != address(0)) {
            owed[user] = earned(user);
            paidPerToken[user] = accPerToken;
        }
    }

    /// @dev Adds `amount`, whatever is left of the running stream and the queue to a fresh STREAM-long stream.
    function _notify(uint256 amount) private {
        uint256 left = 0;
        if (block.timestamp < periodFinish) left = (periodFinish - block.timestamp) * rewardRate / ACC;
        uint256 total = amount + left + queued;
        queued = 0;
        rewardRate = total * ACC / STREAM;
        lastUpdate = block.timestamp;
        periodFinish = block.timestamp + STREAM;
    }
}
