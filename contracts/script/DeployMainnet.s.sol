// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {VairaStake} from "../src/VairaStake.sol";

/// Robinhood Chain mainnet (4663). Run about one hour after launch, once the $VAIRA address exists.
/// Env: ME (deployer), TOKEN ($VAIRA), MIN_STAKE (wei of $VAIRA before a stream starts; 1e24 = 1,000,000 VAIRA).
contract DeployMainnet is Script {
    function run() external {
        require(block.chainid == 4663, "mainnet only");
        address me = vm.envAddress("ME");
        address tok = vm.envAddress("TOKEN");
        uint256 minStake = vm.envUint("MIN_STAKE");
        vm.startBroadcast(me);
        VairaStake st = new VairaStake(tok, minStake);
        vm.stopBroadcast();
        console2.log("VairaStake", address(st));
    }
}
