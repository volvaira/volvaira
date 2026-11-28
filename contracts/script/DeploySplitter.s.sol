// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {VairaFeeSplitter} from "../src/VairaFeeSplitter.sol";

/// Robinhood Chain mainnet (4663). Deploys the $VAIRA creator-fee splitter (10% VairaStake, 90% owner).
/// Env: ME (deployer), CURVE, ESCROW, STAKE, OWNER.
/// After deploy the current fee recipient must call factory.transferCreatorFeeRecipient(token, splitter).
contract DeploySplitter is Script {
    function run() external {
        require(block.chainid == 4663, "mainnet only");
        address me = vm.envAddress("ME");
        address curve = vm.envAddress("CURVE");
        address escrow = vm.envAddress("ESCROW");
        address stake = vm.envAddress("STAKE");
        address owner = vm.envAddress("OWNER");
        vm.startBroadcast(me);
        VairaFeeSplitter sp = new VairaFeeSplitter(curve, escrow, stake, owner);
        vm.stopBroadcast();
        console2.log("VairaFeeSplitter", address(sp));
    }
}
