// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console2} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {VairaStake} from "../src/VairaStake.sol";
import {VairaFeeSplitter} from "../src/VairaFeeSplitter.sol";

contract MockToken is ERC20 {
    constructor() ERC20("Volvaira", "VAIRA") {}
    function mint(address to, uint256 a) external { _mint(to, a); }
}

contract MockEscrow {
    mapping(address => uint256) public balanceOf;
    bool public broken;
    function setBroken(bool b) external { broken = b; }
    function credit(address r) external payable { balanceOf[r] += msg.value; }
    function claim() external returns (uint256 a) {
        require(!broken, "broken");
        a = balanceOf[msg.sender];
        require(a > 0, "NoBalance");
        balanceOf[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: a}("");
        require(ok);
    }
}

contract MockCurve {
    bool public graduated;
    MockEscrow public escrow;
    address public recipient;
    uint256 public creatorTaxBalance;
    uint256 public sweeps;
    constructor(MockEscrow e) { escrow = e; }
    function setRecipient(address r) external { recipient = r; }
    function accrue() external payable { creatorTaxBalance += msg.value; }
    function graduate() external { graduated = true; }
    function sweepFees(uint256) external {
        require(msg.sender == recipient, "NotFeeSweepOperator");
        require(!graduated, "Graduated");
        sweeps++;
        uint256 a = creatorTaxBalance;
        creatorTaxBalance = 0;
        if (a > 0) escrow.credit{value: a}(recipient);
    }
}

contract Toggle {
    bool public open;
    function setOpen(bool o) external { open = o; }
    receive() external payable { require(open, "closed"); }
    function fund() external payable { require(open, "closed"); }
}

/// Tries to re-enter the splitter when paid.
contract Reenterer {
    VairaFeeSplitter public sp;
    bool public reverted;
    function set(VairaFeeSplitter s) external { sp = s; }
    receive() external payable {
        try sp.harvest() {} catch { reverted = true; }
    }
}

contract VairaFeeSplitterTest is Test {
    MockToken tok;
    MockEscrow esc;
    MockCurve cur;
    VairaStake st;
    VairaFeeSplitter sp;
    address owner = makeAddr("owner");
    address alice = makeAddr("alice");

    function setUp() public {
        vm.warp(1_800_000_000);
        tok = new MockToken();
        esc = new MockEscrow();
        cur = new MockCurve(esc);
        st = new VairaStake(address(tok), 0);
        sp = new VairaFeeSplitter(address(cur), address(esc), address(st), owner);
        cur.setRecipient(address(sp));
        tok.mint(alice, 100e18);
        vm.startPrank(alice);
        tok.approve(address(st), type(uint256).max);
        st.stake(100e18);
        vm.stopPrank();
    }

    function _accrue(uint256 a) internal { vm.deal(address(this), a); cur.accrue{value: a}(); }

    function test_constructorChecks() public {
        vm.expectRevert(bytes("code"));
        new VairaFeeSplitter(address(0xBEEF), address(esc), address(st), owner);
        vm.expectRevert(bytes("owner"));
        new VairaFeeSplitter(address(cur), address(esc), address(st), address(0));
    }

    function test_harvestSplits10_90() public {
        _accrue(1 ether);
        assertEq(sp.pending(), 0); // still on the curve
        sp.harvest();
        assertEq(st.totalFunded(), 0.1 ether);
        assertEq(owner.balance, 0.9 ether);
        assertEq(address(sp).balance, 0);
        assertEq(sp.totalHarvested(), 1 ether);
        assertEq(sp.totalToStake(), 0.1 ether);
        assertEq(sp.totalToOwner(), 0.9 ether);
    }

    function test_pendingCountsEscrowAndBalance() public {
        vm.deal(address(this), 3 ether);
        esc.credit{value: 1 ether}(address(sp));
        (bool ok,) = address(sp).call{value: 2 ether}("");
        assertTrue(ok);
        assertEq(sp.pending(), 3 ether);
        sp.harvest();
        assertEq(st.totalFunded(), 0.3 ether);
        assertEq(owner.balance, 2.7 ether);
    }

    function test_afterGraduationOnlyClaims() public {
        cur.graduate();
        vm.deal(address(this), 1 ether);
        esc.credit{value: 1 ether}(address(sp));
        sp.harvest();
        assertEq(cur.sweeps(), 0);
        assertEq(owner.balance, 0.9 ether);
        assertEq(st.totalFunded(), 0.1 ether);
    }

    function test_nothingToHarvestIsNoop() public {
        sp.harvest();
        assertEq(sp.totalHarvested(), 0);
    }

    function test_brokenEscrowDoesNotBlockSplitOfBalance() public {
        esc.setBroken(true);
        vm.deal(address(this), 2 ether);
        esc.credit{value: 1 ether}(address(sp));
        (bool ok,) = address(sp).call{value: 1 ether}("");
        assertTrue(ok);
        sp.harvest();
        assertEq(owner.balance, 0.9 ether);
        assertEq(st.totalFunded(), 0.1 ether);
        esc.setBroken(false);
        sp.harvest();
        assertEq(owner.balance, 1.8 ether);
    }

    function test_dustStakeShareCarriesOver() public {
        _accrue(5e13); // 10% = 5e12 < MIN_FUND
        sp.harvest();
        assertEq(st.totalFunded(), 0);
        assertEq(sp.stakeOwed(), 5e12);
        assertEq(owner.balance, 45e12);
        assertEq(address(sp).balance, 5e12);
        _accrue(5e13);
        sp.harvest();
        assertEq(st.totalFunded(), 1e13);
        assertEq(sp.stakeOwed(), 0);
        assertEq(owner.balance, 9e13);
        assertEq(address(sp).balance, 0);
    }

    function test_failingOwnerDoesNotBlockStake() public {
        Toggle o = new Toggle();
        VairaFeeSplitter s2 = new VairaFeeSplitter(address(cur), address(esc), address(st), address(o));
        cur.setRecipient(address(s2));
        _accrue(1 ether);
        s2.harvest();
        assertEq(st.totalFunded(), 0.1 ether);
        assertEq(s2.ownerOwed(), 0.9 ether);
        // a new harvest does not re-split the owed share
        _accrue(1 ether);
        s2.harvest();
        assertEq(st.totalFunded(), 0.2 ether);
        assertEq(s2.ownerOwed(), 1.8 ether);
        o.setOpen(true);
        s2.flush();
        assertEq(address(o).balance, 1.8 ether);
        assertEq(s2.ownerOwed(), 0);
        assertEq(address(s2).balance, 0);
    }

    function test_failingStakeDoesNotBlockOwner() public {
        Toggle s = new Toggle();
        VairaFeeSplitter s2 = new VairaFeeSplitter(address(cur), address(esc), address(s), owner);
        cur.setRecipient(address(s2));
        _accrue(1 ether);
        s2.harvest();
        assertEq(owner.balance, 0.9 ether);
        assertEq(s2.stakeOwed(), 0.1 ether);
        s.setOpen(true);
        s2.flush();
        assertEq(address(s).balance, 0.1 ether);
        assertEq(s2.stakeOwed(), 0);
    }

    function test_reentryBlocked() public {
        Reenterer r = new Reenterer();
        VairaFeeSplitter s2 = new VairaFeeSplitter(address(cur), address(esc), address(st), address(r));
        r.set(s2);
        cur.setRecipient(address(s2));
        _accrue(1 ether);
        s2.harvest();
        assertTrue(r.reverted());
        assertEq(address(r).balance, 0.9 ether);
    }

    function testFuzz_conservation(uint96 a, uint96 b) public {
        _accrue(a);
        sp.harvest();
        vm.deal(address(this), b);
        esc.credit{value: b}(address(sp));
        sp.harvest();
        uint256 total = uint256(a) + b;
        assertEq(owner.balance + st.totalFunded() + address(sp).balance, total);
        assertEq(address(sp).balance, sp.stakeOwed());
        assertLt(sp.stakeOwed(), 1e13);
        assertApproxEqAbs(owner.balance, total - total / 10, 2);
    }
}

/// Robinhood Chain mainnet fork: make the splitter the real $VAIRA fee recipient, then harvest.
contract VairaFeeSplitterForkTest is Test {
    address constant TOKEN = 0x21d11580aAD2d5E1f5456085894621a6f564d86c;
    address constant CURVE = 0x6b7A01A0715d92f3633075A93e6C5d8050970d46;
    address constant ESCROW = 0xd3AFEB2a57f70eF218Aa82451c51B2fb0416Ac9e;
    address constant FACTORY = 0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e;
    address constant STAKE = 0x69c880761DCF6d21111E50f47fB9f5DFaeD1Da14;
    /// Current creator-fee recipient of $VAIRA. Not hardcoded here: set FORK_FEE_RECIPIENT to run this test.
    address OWNER;

    function test_fork_harvestRoutesRealFees() public {
        OWNER = vm.envOr("FORK_FEE_RECIPIENT", address(0));
        if (OWNER == address(0)) {
            vm.skip(true);
            return;
        }
        try vm.envString("FORK_RPC") returns (string memory u) {
            vm.createSelectFork(u);
        } catch {
            vm.createSelectFork("robinhood_fork");
        }
        VairaFeeSplitter sp = new VairaFeeSplitter(CURVE, ESCROW, STAKE, OWNER);

        uint256 escOld = IEsc(ESCROW).balanceOf(OWNER);
        vm.prank(OWNER);
        IFac(FACTORY).transferCreatorFeeRecipient(TOKEN, address(sp));

        // the old recipient can no longer sweep; the splitter can
        vm.prank(OWNER);
        vm.expectRevert();
        ICur(CURVE).sweepFees(0);

        uint256 funded0 = IStake(STAKE).totalFunded();
        uint256 pot0 = IStake(STAKE).stakerPot();
        uint256 own0 = OWNER.balance;
        uint256 curveBal0 = CURVE.balance;
        console2.log("curve ETH", curveBal0);
        console2.log("owner escrow claimable (old recipient)", escOld);
        console2.log("splitter pending before", sp.pending());

        sp.harvest();
        uint256 h = sp.totalHarvested();
        console2.log("harvested", h);
        console2.log("to stake", IStake(STAKE).totalFunded() - funded0);
        console2.log("to owner", OWNER.balance - own0);
        assertGt(h, 0, "nothing harvested");
        assertEq(IStake(STAKE).totalFunded() - funded0, h / 10 >= 1e13 ? h / 10 : 0);
        assertEq(IStake(STAKE).stakerPot() - pot0, IStake(STAKE).totalFunded() - funded0);
        assertEq(OWNER.balance - own0, h - h / 10);
        // fees already credited to the old recipient stay claimable by it
        assertEq(IEsc(ESCROW).balanceOf(OWNER), escOld);

        // more trading tax later: a second harvest works too
        vm.deal(address(sp), address(sp).balance + 0.01 ether);
        sp.harvest();
        assertEq(address(sp).balance, sp.stakeOwed());
    }
}

interface IFac { function transferCreatorFeeRecipient(address token, address newRecipient) external; }
interface ICur { function sweepFees(uint256) external; }
interface IEsc { function balanceOf(address) external view returns (uint256); }
interface IStake { function totalFunded() external view returns (uint256); function stakerPot() external view returns (uint256); }
