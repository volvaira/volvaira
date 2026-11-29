# @volvaira/oak-recipe

Volvaira tools for [Oak Agent Kit](https://oakagentkit.org) and any other agent framework on Robinhood Chain (chain id 4663).

The package has two parts:

1. **`recipes/*.recipe.json`**: declarative [`oak-recipe/v1`](https://github.com/OakAgentKit/oak/blob/main/CONTRIBUTING.md) recipes for the VairaStake contract. Oak imports them as data only with `oak recipes add`. No code from this package runs inside Oak.
2. **`dist/`**: a TypeScript module with 11 tools in the shape Oak uses internally (`{ name, inputSchema, execute(args, wallet) }`, plus `description` and `readOnly`). It covers the public Volvaira API and prepare-only VairaStake actions. It works with any MCP server or agent framework.

Not affiliated with Robinhood or with Oak. Not financial advice.

## Contracts

| | Address |
|---|---|
| $VAIRA (ERC-20, 18 decimals) | `0x21d11580aAD2d5E1f5456085894621a6f564d86c` |
| VairaStake ([Sourcify, exact match](https://sourcify.dev/server/repo-ui/4663/0x69c880761DCF6d21111E50f47fB9f5DFaeD1Da14)) | `0x69c880761DCF6d21111E50f47fB9f5DFaeD1Da14` |

VairaStake has no admin, no pause, no proxy and no lock. Stakers share only the ETH that is actually funded from creator fees. Each funding is streamed pro rata over 1 hour, and rewards accrue only while the total stake is at or above the contract minimum.

## Use with Oak Agent Kit

```sh
npm install -g @oakagentkit/addon
oak recipes add @volvaira/oak-recipe
```

Oak then lists these recipes as `volvaira.<name>`, labelled *as-is, not reviewed by Oak*:

| Recipe | Kind | Contract call |
|---|---|---|
| `volvaira.stake` | tx | exact-amount `approve` on $VAIRA, then `stake(uint256)` |
| `volvaira.withdraw` | tx | `withdraw(uint256)` |
| `volvaira.claim` | tx | `claim()` |
| `volvaira.exit` | tx | `exit()`: withdraws the whole stake and claims |
| `volvaira.earned` | read | `earned(address)`: claimable ETH in wei |
| `volvaira.staked-of` | read | `stakedOf(address)` |
| `volvaira.total-staked` | read | `totalStaked()` |
| `volvaira.streaming` | read | `streaming()` |

Amounts are decimal base-unit strings: `"1000000000000000000"` is 1 VAIRA. Oak builds the transactions, previews them, asks for a yes in chat and signs with its local wallet.

## Use the TypeScript tools

```sh
npm install @volvaira/oak-recipe viem
```

```ts
import { createVolvairaTools, runVolvairaTool, prepareStake } from '@volvaira/oak-recipe';

// Reads: public API, no key
const feeds = await runVolvairaTool('volvaira_feeds');
const rim = await runVolvairaTool('volvaira_rimtest', {
  symbol: 'TSLA',
  days: 30,
  rules: { putOtmPct: 10, callOtmPct: 10, tenorDays: 7, sizeUsd: 1000, breakerPct: 15, volDays: 30 },
});

// Writes: prepare only. Pass the person's own address to check allowance and balance first.
const prepared = await runVolvairaTool('volvaira_stake', { amount: '1000000000000000000' }, { wallet: '0xYourWallet' });
// prepared.transactions = [{ to, data, value: '0', chainId: 4663, description }, ...] in signing order
// prepared.summary, prepared.steps, prepared.warnings, prepared.approvalRequired

// Or build calldata offline, with no network call:
const tx = prepareStake(10n ** 18n, { currentAllowance: 0n });
```

To sign, the person's own wallet sends each entry of `transactions` in order, for example with viem's `walletClient.sendTransaction({ to, data, value: BigInt(value) })`. The package never holds or asks for a key.

### Tools

| Tool | Kind | Source |
|---|---|---|
| `volvaira_spinners` | read | `GET /api/spinners`: paper wheel spinners, rules, status |
| `volvaira_spinlog` | read | `GET /api/spinlog?spinner=<id>&limit=<n>`: decisions with Chainlink roundIds |
| `volvaira_feeds` | read | `GET /api/feeds`: RH stock-token Chainlink feeds, price, round, realized vol |
| `volvaira_rimtest` | read | `POST /api/rimtest`: paper wheel backtest over real rounds (max 180 days) |
| `volvaira_stake_stats` | read | `GET /api/stake`: VairaStake totals |
| `volvaira_staker` | read | `GET /api/stake/<address>`: stake, earned ETH, balance, allowance |
| `volvaira_fees` | read | `GET /api/fees`: harvested creator fees and the stakers' share |
| `volvaira_stake` | prepare | exact `approve` (skipped if the allowance already covers it) + `stake` |
| `volvaira_withdraw` | prepare | `withdraw`; refuses an amount above the current stake |
| `volvaira_claim` | prepare | `claim`; warns when nothing is earned |
| `volvaira_exit` | prepare | `exit` |

`createVolvairaModule(ctx)` returns `{ name: 'volvaira', tools }`. `ctx.http` takes a custom `fetch` (Oak's `ModuleContext.http` fits), and `ctx.apiBase` sets another API origin. The same reads are also available as a hosted MCP server at `https://volvaira.xyz/mcp` (7 read-only tools).

## Safety

- **Prepare only.** Write tools return unsigned transactions, a plain summary and the steps. Nothing is signed or sent. Ask the person for a clear yes before signing.
- **Exact approvals.** The approve step is for exactly the staked amount, never unlimited.
- **Paper only.** Spinners and Rim tests are synthetic: options are priced with Black-Scholes (r = 0) from Chainlink feed volatility. No order is placed anywhere. Simulated results do not predict future results.
- **No promises.** Staking earns only ETH that is actually funded. Funding depends on trading activity and can be zero.
- Claimed ETH goes to the signing address. A contract wallet that cannot receive ETH would make `claim` revert.

## Development

```sh
npm install
npm test     # builds, then runs node:test
```

The tests check every selector and signature against the verified Sourcify ABI (`test/fixtures/VairaStake.sourcify.json`). They also validate each recipe against the `oak-recipe/v1` JSON schema (MIT, from `@oakagentkit/addon`), decode the prepared calldata, and mock `fetch` for the read tools.

## License

MIT
