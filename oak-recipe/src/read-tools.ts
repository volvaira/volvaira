import type { Address } from 'viem';
import { PAPER_NOTICE } from './constants.js';
import { apiRequest } from './http.js';
import type { ToolContext, VolvairaTool } from './types.js';
import { asAddress, asOptionalNumber, asString, ArgError } from './validate.js';

const addressSchema = { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$', description: 'Wallet address (0x…)' };

/** Rule bounds enforced by the Volvaira server (server/src/wheel.ts RULE_LIMITS). */
export const RIM_RULE_LIMITS = {
  putOtmPct: { min: 0, max: 50, description: 'Put strike, % below spot (default 5)' },
  callOtmPct: { min: 0, max: 50, description: 'Call strike, % above spot (default 5)' },
  tenorDays: { min: 1, max: 60, description: 'Option tenor in days (default 7)' },
  sizeUsd: { min: 100, max: 10_000_000, description: 'Notional USD, cash secured (default 10000)' },
  breakerPct: { min: 1, max: 90, description: 'Breaker: max drawdown % from the equity peak (default 20)' },
  volDays: { min: 5, max: 120, description: 'Realized volatility window in days (default 20)' },
} as const;

function withPaper(data: unknown): unknown {
  return { notice: PAPER_NOTICE, data };
}

export function createReadTools(ctx: ToolContext = {}): VolvairaTool[] {
  return [
    {
      name: 'volvaira_spinners',
      description:
        'List Volvaira spinners: paper wheel-strategy agents on Robinhood Chain stock-token Chainlink feeds (house and user spinners), with rules, status and paper equity. Paper only, no orders are placed.',
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      readOnly: true,
      async execute() {
        return withPaper(await apiRequest(ctx, '/api/spinners'));
      },
    },
    {
      name: 'volvaira_spinlog',
      description:
        'Read the decision log of one spinner (or the house log when spinner is omitted). Every entry carries the Chainlink feed and roundId it used, so it can be checked on chain.',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          spinner: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$', description: 'Spinner id from volvaira_spinners, e.g. "nvda-conservative". Omit for the house log.' },
          limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Entries to return (default 50)' },
        },
      },
      readOnly: true,
      async execute(args) {
        const q = new URLSearchParams();
        if (args.spinner !== undefined) q.set('spinner', asString(args.spinner, 'spinner', /^[A-Za-z0-9_-]{1,64}$/));
        const limit = asOptionalNumber(args.limit, 'limit', 1, 500, true);
        if (limit !== undefined) q.set('limit', String(limit));
        const qs = q.toString();
        return withPaper(await apiRequest(ctx, `/api/spinlog${qs ? `?${qs}` : ''}`));
      },
    },
    {
      name: 'volvaira_feeds',
      description:
        'Read every Robinhood Chain stock-token Chainlink feed Volvaira tracks: latest price, roundId, age, market-hours pause state and realized volatility.',
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      readOnly: true,
      async execute() {
        return await apiRequest(ctx, '/api/feeds');
      },
    },
    {
      name: 'volvaira_rimtest',
      description:
        'Run a Rim test: backtest a paper wheel strategy over real Chainlink rounds for one stock token. Synthetic options (Black-Scholes, r = 0). Results are simulated, not a forecast.',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['symbol'],
        properties: {
          symbol: { type: 'string', pattern: '^[A-Za-z0-9.-]{1,16}$', description: 'Feed id or ticker from volvaira_feeds, e.g. "TSLA"' },
          days: { type: 'integer', minimum: 1, maximum: 180, description: 'Lookback window in days (max 180)' },
          rules: {
            type: 'object',
            additionalProperties: false,
            properties: Object.fromEntries(
              Object.entries(RIM_RULE_LIMITS).map(([k, v]) => [k, { type: 'number', minimum: v.min, maximum: v.max, description: v.description }]),
            ),
          },
        },
      },
      readOnly: true,
      async execute(args) {
        const symbol = asString(args.symbol, 'symbol', /^[A-Za-z0-9.-]{1,16}$/);
        const body: Record<string, unknown> = { symbol };
        const days = asOptionalNumber(args.days, 'days', 1, 180, true);
        if (days !== undefined) body.days = days;
        if (args.rules !== undefined) {
          if (!args.rules || typeof args.rules !== 'object' || Array.isArray(args.rules)) throw new ArgError('rules must be an object.');
          const rules: Record<string, number> = {};
          for (const [k, v] of Object.entries(args.rules as Record<string, unknown>)) {
            const lim = RIM_RULE_LIMITS[k as keyof typeof RIM_RULE_LIMITS];
            if (!lim) throw new ArgError(`Unknown rule ${k}.`);
            const n = asOptionalNumber(v, `rules.${k}`, lim.min, lim.max);
            if (n !== undefined) rules[k] = n;
          }
          body.rules = rules;
        }
        return withPaper(await apiRequest(ctx, '/api/rimtest', { method: 'POST', body }));
      },
    },
    {
      name: 'volvaira_stake_stats',
      description:
        'Read the VairaStake contract: total staked $VAIRA, whether ETH is streaming to stakers, funding totals and contract links.',
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      readOnly: true,
      async execute() {
        return await apiRequest(ctx, '/api/stake');
      },
    },
    {
      name: 'volvaira_staker',
      description:
        'Read one address in VairaStake: staked $VAIRA, ETH earned and claimable now, wallet $VAIRA balance and current allowance to the stake contract.',
      inputSchema: { type: 'object', additionalProperties: false, properties: { address: addressSchema } },
      readOnly: true,
      async execute(args, wallet?: Address) {
        const address = asAddress(args.address ?? wallet, 'address');
        return await apiRequest(ctx, `/api/stake/${address}`);
      },
    },
    {
      name: 'volvaira_fees',
      description:
        'Read the Volvaira fee splitter: creator fees harvested so far, the share sent to VairaStake for stakers, and fees waiting for the next harvest.',
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      readOnly: true,
      async execute() {
        return await apiRequest(ctx, '/api/fees');
      },
    },
  ];
}
