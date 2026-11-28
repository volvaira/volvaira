// Shapes of the Volvaira API (server/src). The API is the source of truth.
export type Feed = {
  id: string; symbol: string; name: string; token: string; hours: '24/5' | '24/7'; feed: string; feedName: string;
  price: number; roundId: string; updatedAt: string; ageSec: number; paused: boolean; pauseReason: string | null;
  vol20d: number | null; historyFrom: string | null; rounds: number | null; link: string;
};
export type Feeds = { chainId: number; count: number; feeds: Feed[]; readAt: string };
export type Decision = {
  seq?: number; spinner?: string; symbol?: string; ticker?: string; t: number; at: string; action: string; phase: string;
  feed: string; roundId: string | null; roundAt: string | null; price: number | null; strike?: number; premium?: number;
  premiumTotal?: number; qty?: number; vol?: number; expiry?: string; reason: string; cash: number; shares: number; equity: number | null;
  note?: string; reasonModel?: string | null;
};
export type Rules = { putOtmPct: number; callOtmPct: number; tenorDays: number; sizeUsd: number; breakerPct: number; volDays: number };
export type Spinner = {
  id: string; name: string; kind: 'house' | 'paper'; symbol: string; ticker: string | null; hours: string | null; feed: string | null;
  rules: Rules; note: string | null; createdAt: string; lastTick: string | null; ticks: number; decisions: number; status: string; phase: string;
  cash: number; shares: number; costBasis: number | null;
  openOption: { kind: 'put' | 'call'; strike: number; qty: number; premium: number; expiry: string; vol: number } | null;
  markPrice: number | null; equity: number | null; pnl: number | null; pnlPct: number | null; premiumsCollected: number;
  assignments: number; calledAway: number; expiredWorthless: number; maxDrawdownPct: number; lastDecision: Decision | null; log: string;
};
export type Spinners = { house: Spinner[]; paperSpinners?: Spinner[] };
export type SpinLog = { spinner: string | null; entries: Decision[]; total?: number };
export type StakeLive = {
  deployed: true; address: string; links: { blockscout: string; sourcify: string; source: string }; block: number;
  token: { address: string; symbol: string | null; decimals: number; link: string }; mechanic: string; streamSec: number; minFundEth: string;
  totalStaked: string; minTotalStake: string; thresholdMet: boolean; totalFundedEth: string; fundings: number; lastFundedAt: string | null;
  totalPaidToStakersEth: string; stakerPotEth: string; queuedEth: string;
  stream: { active: boolean; ethPerHour: string; ethLeft: string; periodFinish: string | null };
  readAt: string;
};
export type StakeStats = { deployed: false; message: string; mechanic: string; address: null } | StakeLive;
export type Stats = {
  ca: string | null; chainId: number; feeds: { total: number; live: number; paused: number };
  spinners: { house: number; paper: number; spinLogEntries: number }; rimtests: number;
  stake: { deployed: boolean; address: string | null; totalStaked?: string; totalFundedEth?: string; fundings?: number; lastFundedAt?: string | null; totalPaidToStakersEth?: string; message?: string };
  readAt: string;
};
export type Feature = { id: string; feature: string; status: string; proof: unknown; json: string; try: string };
export type Dashboard = { generatedAt: string; features: Feature[]; stats: Stats };
