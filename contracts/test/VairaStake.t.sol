// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {VairaStake} from "../src/VairaStake.sol";

contract MockToken is ERC20 {
    constructor() ERC20("Volvaira", "VAIRA") {}
    function mint(address to, uint256 a) external { _mint(to, a); }
}

contract VairaStakeTest is Test {
    MockToken tok;
    VairaStake st;
    address funder = makeAddr("funder");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    uint256 internal now_ = 1_800_000_000;

    function _skip(uint256 d) internal { now_ += d; vm.warp(now_); }
    function _fund(uint256 a) internal { vm.deal(funder, a); vm.prank(funder); st.fund{value: a}(); }

    function setUp() public {
        vm.warp(now_);
        tok = new MockToken();
        st = new VairaStake(address(tok), 0);
        tok.mint(alice, 1_000e18);
        tok.mint(bob, 1_000e18);
        vm.prank(alice); tok.approve(address(st), type(uint256).max);
        vm.prank(bob); tok.approve(address(st), type(uint256).max);
    }

    function test_constructorNeedsAContract() public {
        vm.expectRevert(bytes("token"));
        new VairaStake(address(0xBEEF), 0);
    }

    function test_fundStreamsOverAnHour() public {
        vm.prank(alice); st.stake(100e18);
        _fund(1 ether);
        assertEq(st.stakerPot(), 1 ether);
        assertTrue(st.streaming());
        _skip(30 minutes);
        assertApproxEqAbs(st.earned(alice), 0.5 ether, 1e6);
        _skip(2 hours);
        assertApproxEqAbs(st.earned(alice), 1 ether, 1e6);
        vm.prank(alice); st.claim();
        assertApproxEqAbs(alice.balance, 1 ether, 1e6);
        assertEq(st.totalFunded(), 1 ether);
        assertEq(st.fundings(), 1);
    }

    function test_plainTransferFunds() public {
        vm.prank(alice); st.stake(1e18);
        vm.deal(funder, 1 ether);
        vm.prank(funder);
        (bool ok,) = address(st).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(st.totalFunded(), 1 ether);
    }

    function test_zeroFundReverts() public {
        vm.expectRevert(VairaStake.ZeroAmount.selector);
        st.fund{value: 0}();
        vm.deal(address(this), 1 ether);
        vm.expectRevert(VairaStake.ZeroAmount.selector);
        st.fund{value: 1e13 - 1}();
    }

    function test_dustStakerCannotKeepStreamAfterDroppingBelowThreshold() public {
        VairaStake s = new VairaStake(address(tok), 100e18);
        vm.prank(alice); tok.approve(address(s), type(uint256).max);
        vm.deal(funder, 1 ether); vm.prank(funder); s.fund{value: 1 ether}();
        vm.prank(alice); s.stake(100e18);           // crosses: stream starts
        vm.prank(alice); s.withdraw(100e18 - 1);    // same block: leaves 1 wei staked
        _skip(1 hours);
        assertEq(s.earned(alice), 0, "dust earns nothing");
        vm.prank(bob); tok.approve(address(s), type(uint256).max);
        vm.prank(bob); s.stake(100e18);             // crosses again
        _skip(1 hours);
        assertApproxEqAbs(s.earned(bob), 1 ether, 1e9);
    }

    function test_proRataAndLateJoiner() public {
        vm.prank(alice); st.stake(300e18);
        _fund(1 ether);
        _skip(30 minutes);
        vm.prank(bob); st.stake(100e18);
        _skip(30 minutes);
        assertApproxEqAbs(st.earned(alice), 0.875 ether, 1e6);
        assertApproxEqAbs(st.earned(bob), 0.125 ether, 1e6);
    }

    function test_secondFundRollsLeftover() public {
        vm.prank(alice); st.stake(1e18);
        _fund(1 ether);
        _skip(30 minutes);
        _fund(1 ether); // 0.5 left + 1 new over a fresh hour
        _skip(1 hours);
        assertApproxEqAbs(st.earned(alice), 2 ether, 1e6);
    }

    function test_noStakersQueues() public {
        _fund(1 ether);
        assertEq(st.queued(), 1 ether);
        _skip(3 hours);
        vm.prank(bob); st.stake(10e18);
        assertEq(st.queued(), 0);
        _skip(1 hours);
        assertApproxEqAbs(st.earned(bob), 1 ether, 1e6);
    }

    function test_everyoneLeavesMidStream() public {
        vm.prank(alice); st.stake(10e18);
        _fund(2 ether);
        _skip(15 minutes);
        vm.prank(alice); st.exit();
        _skip(2 hours);
        vm.prank(bob); st.stake(10e18);
        _skip(1 hours);
        vm.prank(bob); st.claim();
        assertApproxEqAbs(alice.balance, 0.5 ether, 1e9);
        assertApproxEqAbs(bob.balance, 1.5 ether, 1e9);
    }

    function test_minTotalStakeHoldsFundingBack() public {
        VairaStake s = new VairaStake(address(tok), 100e18);
        vm.prank(alice); tok.approve(address(s), type(uint256).max);
        vm.prank(bob); tok.approve(address(s), type(uint256).max);
        vm.prank(alice); s.stake(1);
        vm.deal(funder, 1 ether); vm.prank(funder); s.fund{value: 1 ether}();
        assertEq(s.queued(), 1 ether);
        _skip(2 hours);
        assertEq(s.earned(alice), 0);
        vm.prank(bob); s.stake(100e18);
        assertEq(s.queued(), 0);
        _skip(1 hours);
        assertApproxEqAbs(s.earned(bob) + s.earned(alice), 1 ether, 1e9);
        assertGt(s.earned(bob), 0.99 ether);
    }

    function test_withdrawExact() public {
        vm.prank(alice); st.stake(123e18);
        vm.prank(alice); st.withdraw(23e18);
        assertEq(tok.balanceOf(alice), 900e18);
        vm.prank(alice);
        vm.expectRevert(VairaStake.ZeroAmount.selector);
        st.withdraw(101e18);
    }

    function test_invariant_randomSequence(uint256 seed) public {
        address[3] memory us = [alice, bob, makeAddr("carol")];
        tok.mint(us[2], 1_000e18);
        vm.prank(us[2]); tok.approve(address(st), type(uint256).max);
        uint256 paid;
        for (uint256 i = 0; i < 40; i++) {
            uint256 r = uint256(keccak256(abi.encode(seed, i)));
            address u = us[r % 3];
            uint256 op = (r >> 8) % 5;
            if (op == 0) { vm.prank(u); st.stake(((r >> 16) % 100e18) + 1); }
            else if (op == 1) { uint256 b = st.stakedOf(u); if (b > 0) { vm.prank(u); st.withdraw(((r >> 16) % b) + 1); } }
            else if (op == 2) { uint256 b0 = u.balance; vm.prank(u); st.claim(); paid += u.balance - b0; }
            else if (op == 3) { _fund(((r >> 16) % 5 ether) + 1e13); }
            _skip((r >> 32) % 2 hours);
            assertEq(address(st).balance, st.stakerPot());
            uint256 sum = st.earned(us[0]) + st.earned(us[1]) + st.earned(us[2]);
            assertLe(sum + st.queued(), st.stakerPot() + 3);
        }
        assertEq(paid + st.stakerPot(), st.totalFunded());
    }
}
