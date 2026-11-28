// Site constants. Live values (CA, VairaStake address, every number) come from the Volvaira API at request time.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://volvaira.xyz').replace(/\/$/, '');
export const X_URL = 'https://x.com/volvaira';
export const X_HANDLE = '@volvaira';
export const TG_URL = 'https://t.me/volvaira';
export const DOMAIN = 'volvaira.xyz';
export const CHAIN_ID = 4663;
export const RPC_URL = 'https://robinhood-rpc.publicnode.com';
export const EXPLORER = 'https://robinhoodchain.blockscout.com';
export const ponsUrl = (ca: string) => `https://ponsfamily.com/launchpad/${ca}`;
export const dexUrl = (ca: string) => `https://dexscreener.com/robinhood/${ca}`;
export const TAGLINE = 'Wheel agents for stock tokens. Every turn on the record.';
export const DESCRIPTION = 'Volvaira runs no-code wheel-strategy agents on Robinhood Chain stock tokens, paper only, priced from Chainlink feeds. Stake $VAIRA for ETH funded from creator fees.';
export const STAKE_COPY = 'Stakers are paid in ETH: 10% of every creator fee, routed automatically by VairaFeeSplitter. Each funding is streamed over about one hour once at least 1,000,000 $VAIRA is staked; ETH funded below that waits in a queue. No admin, no lock, no fixed amount or schedule.';
export const NAV = [
  { href: '/desk', label: 'Spin desk' },
  { href: '/hub', label: 'Hub' },
  { href: '/stake', label: 'Stake' },
  { href: '/fees', label: 'Fees' },
  { href: '/verify', label: 'Verify' },
  { href: '/docs', label: 'Docs' },
];
export const ALL_PAGES = [
  { href: '/', label: 'Home' }, { href: '/desk', label: 'Spin desk' }, { href: '/hub', label: 'Hub' }, { href: '/stake', label: 'Stake' }, { href: '/fees', label: 'Fees' },
  { href: '/verify', label: 'Verify' }, { href: '/token', label: 'Token' }, { href: '/docs', label: 'Docs' }, { href: '/roadmap', label: 'Roadmap' },
  { href: '/shipped', label: 'Shipped' }, { href: '/community', label: 'Community' },
];
