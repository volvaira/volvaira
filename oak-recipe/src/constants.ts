import type { Address } from 'viem';

/** Robinhood Chain mainnet. */
export const CHAIN_ID = 4663 as const;
export const DEFAULT_RPC_URL = 'https://robinhood-rpc.publicnode.com';
export const DEFAULT_API_BASE = 'https://volvaira.xyz';
export const MCP_URL = 'https://volvaira.xyz/mcp';

/** $VAIRA ERC-20 (18 decimals). */
export const VAIRA_TOKEN: Address = '0x21d11580aAD2d5E1f5456085894621a6f564d86c';
export const VAIRA_DECIMALS = 18;
/** VairaStake: stake $VAIRA, stakers share ETH streamed from creator fees. Verified on Sourcify (exact match). */
export const VAIRA_STAKE: Address = '0x69c880761DCF6d21111E50f47fB9f5DFaeD1Da14';

export const LINKS = {
  site: 'https://volvaira.xyz',
  stakeBlockscout: `https://robinhoodchain.blockscout.com/address/${VAIRA_STAKE}`,
  stakeSourcify: `https://sourcify.dev/server/repo-ui/4663/${VAIRA_STAKE}`,
  tokenBlockscout: `https://robinhoodchain.blockscout.com/token/${VAIRA_TOKEN}`,
} as const;

/** Shown with every result that touches spinners or Rim test. */
export const PAPER_NOTICE =
  'Paper only: Volvaira spinners and Rim test use synthetic options priced with Black-Scholes from Chainlink feed volatility. No order is placed anywhere. Past or simulated results say nothing about future results. Not financial advice.';

/** Shown with every prepared transaction. */
export const PREPARE_NOTICE =
  'Prepared only: nothing was signed or sent. Show the summary to the person, ask for a clear yes, then sign each step in order with their own wallet. Staking earns only ETH that is actually funded; nothing is promised.';
