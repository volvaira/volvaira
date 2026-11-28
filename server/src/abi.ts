// Minimal ABIs. VAIRA_STAKE lists the public views the API shows (source: ../contracts/src/VairaStake.sol).
import { parseAbi } from 'viem'

export const AGGREGATOR = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function getRoundData(uint80 roundId) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function phaseId() view returns (uint16)',
  'function decimals() view returns (uint8)',
  'function description() view returns (string)',
])

export const VAIRA_STAKE = parseAbi([
  'function token() view returns (address)',
  'function totalStaked() view returns (uint256)',
  'function totalFunded() view returns (uint256)',
  'function fundings() view returns (uint256)',
  'function lastFundedAt() view returns (uint256)',
  'function totalPaidToStakers() view returns (uint256)',
  'function stakerPot() view returns (uint256)',
  'function queued() view returns (uint256)',
  'function rewardRate() view returns (uint256)',
  'function periodFinish() view returns (uint256)',
  'function streaming() view returns (bool)',
  'function minTotalStake() view returns (uint256)',
  'function STREAM() view returns (uint256)',
  'function MIN_FUND() view returns (uint256)',
  'function stakedOf(address) view returns (uint256)',
  'function earned(address) view returns (uint256)',
])

export const ERC20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function totalSupply() view returns (uint256)',
])
