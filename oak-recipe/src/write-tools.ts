import { encodeFunctionData, formatEther, formatUnits, type Address } from 'viem';
import { erc20Abi, vairaStakeAbi } from './abi.js';
import { CHAIN_ID, LINKS, PREPARE_NOTICE, VAIRA_DECIMALS, VAIRA_STAKE, VAIRA_TOKEN } from './constants.js';
import { apiRequest } from './http.js';
import type { PreparedAction, ToolContext, UnsignedTx, VolvairaTool } from './types.js';
import { ArgError, asAddress, asBaseUnits } from './validate.js';

const vaira = (n: bigint) => `${formatUnits(n, VAIRA_DECIMALS)} VAIRA`;

function tx(to: Address, data: `0x${string}`, description: string): UnsignedTx {
  return { to, data, value: '0', chainId: CHAIN_ID, description };
}

function pack(action: PreparedAction['action'], transactions: UnsignedTx[], summary: string, warnings: string[]): PreparedAction {
  return {
    kind: 'prepared',
    signed: false,
    action,
    chainId: CHAIN_ID,
    transactions,
    summary,
    approvalRequired: transactions.some((t) => t.to === VAIRA_TOKEN),
    steps: transactions.map((t, i) => `${i + 1}. ${t.description}`),
    warnings,
    notice: PREPARE_NOTICE,
  };
}

export interface StakeOptions {
  /** Current allowance of the owner to VairaStake. When it already covers `amount`, the approve step is left out. */
  currentAllowance?: bigint;
}

/** Calldata for VAIRA.approve(VairaStake, amount): exact amount, never unlimited. */
export function encodeApprove(amount: bigint): `0x${string}` {
  return encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [VAIRA_STAKE, amount] });
}

export function prepareStake(amountBaseUnits: string | bigint, options: StakeOptions = {}): PreparedAction {
  const amount = asBaseUnits(amountBaseUnits, 'amount');
  const txs: UnsignedTx[] = [];
  const warnings: string[] = [];
  const needsApprove = options.currentAllowance === undefined || options.currentAllowance < amount;
  if (needsApprove) {
    txs.push(tx(VAIRA_TOKEN, encodeApprove(amount), `Approve exactly ${vaira(amount)} for VairaStake ${VAIRA_STAKE} (not unlimited)`));
  }
  txs.push(
    tx(
      VAIRA_STAKE,
      encodeFunctionData({ abi: vairaStakeAbi, functionName: 'stake', args: [amount] }),
      `Stake ${vaira(amount)} in VairaStake`,
    ),
  );
  if (options.currentAllowance === undefined) warnings.push('Allowance was not checked; the approve step is included. Skip it only if the wallet already approved at least this amount.');
  const summary =
    `Stake ${vaira(amount)} in VairaStake (${VAIRA_STAKE}) on Robinhood Chain (4663). ` +
    `${needsApprove ? 'Step 1 approves exactly that amount of $VAIRA, step 2 stakes it.' : 'The existing allowance already covers it, so there is one step.'} ` +
    'Stakers share only the ETH that is actually funded from creator fees, pro rata, streamed over 1 hour per funding; rewards accrue only while total stake is at or above the contract minimum. ' +
    `You can withdraw any time, no lock, no admin. Contract: ${LINKS.stakeSourcify}`;
  return pack('stake', txs, summary, warnings);
}

export function prepareWithdraw(amountBaseUnits: string | bigint): PreparedAction {
  const amount = asBaseUnits(amountBaseUnits, 'amount');
  return pack(
    'withdraw',
    [tx(VAIRA_STAKE, encodeFunctionData({ abi: vairaStakeAbi, functionName: 'withdraw', args: [amount] }), `Withdraw ${vaira(amount)} from VairaStake`)],
    `Withdraw ${vaira(amount)} of your stake from VairaStake (${VAIRA_STAKE}) back to your wallet. Earned ETH stays claimable; use claim or exit to collect it. Reverts if the amount is more than you staked.`,
    [],
  );
}

export function prepareClaim(): PreparedAction {
  return pack(
    'claim',
    [tx(VAIRA_STAKE, encodeFunctionData({ abi: vairaStakeAbi, functionName: 'claim' }), 'Claim earned ETH from VairaStake')],
    `Claim the ETH you have earned in VairaStake (${VAIRA_STAKE}) to the signing wallet. Your stake stays in place. If nothing is earned the call does nothing but still costs gas.`,
    [],
  );
}

export function prepareExit(): PreparedAction {
  return pack(
    'exit',
    [tx(VAIRA_STAKE, encodeFunctionData({ abi: vairaStakeAbi, functionName: 'exit' }), 'Exit VairaStake: withdraw all staked VAIRA and claim earned ETH')],
    `Exit VairaStake (${VAIRA_STAKE}): withdraw your whole stake and claim all earned ETH in one transaction.`,
    [],
  );
}

interface StakerView {
  stakedRaw?: string;
  earnedRaw?: string;
  walletBalanceRaw?: string;
  allowanceRaw?: string;
}

async function readStaker(ctx: ToolContext, owner: Address): Promise<StakerView | null> {
  try {
    const r = (await apiRequest(ctx, `/api/stake/${owner}`)) as StakerView;
    return r && typeof r === 'object' ? r : null;
  } catch {
    return null;
  }
}

const big = (s: string | undefined) => (typeof s === 'string' && /^[0-9]+$/.test(s) ? BigInt(s) : undefined);

const amountSchema = {
  type: 'string',
  pattern: '^[0-9]{1,78}$',
  description: '$VAIRA amount in base units as a decimal string (18 decimals): "1000000000000000000" = 1 VAIRA',
};
const ownerSchema = {
  type: 'string',
  pattern: '^0x[0-9a-fA-F]{40}$',
  description: 'Optional: the signing wallet, used only to read balance, allowance and stake first. Defaults to the wallet the host passes.',
};

function ownerOf(args: Record<string, unknown>, wallet?: Address): Address | undefined {
  const v = args.owner ?? wallet;
  return v === undefined ? undefined : asAddress(v, 'owner');
}

export function createWriteTools(ctx: ToolContext = {}): VolvairaTool[] {
  return [
    {
      name: 'volvaira_stake',
      description:
        'Prepare staking $VAIRA in VairaStake: an exact-amount ERC-20 approve (when needed) plus stake(amount). Returns unsigned transactions and a summary; never signs or sends. Ask the person for a yes before signing.',
      inputSchema: { type: 'object', additionalProperties: false, required: ['amount'], properties: { amount: amountSchema, owner: ownerSchema } },
      readOnly: false,
      async execute(args, wallet) {
        const amount = asBaseUnits(args.amount, 'amount');
        const owner = ownerOf(args, wallet);
        const view = owner ? await readStaker(ctx, owner) : null;
        const prepared = prepareStake(amount, { currentAllowance: big(view?.allowanceRaw) });
        const bal = big(view?.walletBalanceRaw);
        if (owner && !view) prepared.warnings.push('Could not read the wallet from the Volvaira API; balance and allowance were not checked.');
        if (bal !== undefined && bal < amount) prepared.warnings.push(`Wallet holds ${vaira(bal)}, less than ${vaira(amount)}: stake would revert.`);
        return prepared;
      },
    },
    {
      name: 'volvaira_withdraw',
      description: 'Prepare withdrawing staked $VAIRA from VairaStake (no lock). Returns an unsigned transaction and a summary; never signs or sends.',
      inputSchema: { type: 'object', additionalProperties: false, required: ['amount'], properties: { amount: amountSchema, owner: ownerSchema } },
      readOnly: false,
      async execute(args, wallet) {
        const amount = asBaseUnits(args.amount, 'amount');
        const owner = ownerOf(args, wallet);
        const view = owner ? await readStaker(ctx, owner) : null;
        const staked = big(view?.stakedRaw);
        if (staked !== undefined && staked < amount) {
          throw new ArgError(`Only ${vaira(staked)} is staked by ${owner}; withdraw ${vaira(amount)} would revert.`);
        }
        return prepareWithdraw(amount);
      },
    },
    {
      name: 'volvaira_claim',
      description: 'Prepare claiming earned ETH from VairaStake. Returns an unsigned transaction and a summary; never signs or sends.',
      inputSchema: { type: 'object', additionalProperties: false, properties: { owner: ownerSchema } },
      readOnly: false,
      async execute(args, wallet) {
        const owner = ownerOf(args, wallet);
        const view = owner ? await readStaker(ctx, owner) : null;
        const prepared = prepareClaim();
        const earned = big(view?.earnedRaw);
        if (earned !== undefined) {
          prepared.summary += ` Earned now: ${formatEther(earned)} ETH.`;
          if (earned === 0n) prepared.warnings.push('Nothing is earned yet: the claim would only spend gas.');
        }
        return prepared;
      },
    },
    {
      name: 'volvaira_exit',
      description: 'Prepare exiting VairaStake: withdraw the whole stake and claim earned ETH in one call. Returns an unsigned transaction and a summary; never signs or sends.',
      inputSchema: { type: 'object', additionalProperties: false, properties: { owner: ownerSchema } },
      readOnly: false,
      async execute(args, wallet) {
        const owner = ownerOf(args, wallet);
        const view = owner ? await readStaker(ctx, owner) : null;
        const prepared = prepareExit();
        const staked = big(view?.stakedRaw);
        const earned = big(view?.earnedRaw);
        if (staked !== undefined && earned !== undefined) {
          prepared.summary += ` Now staked: ${vaira(staked)}; earned: ${formatEther(earned)} ETH.`;
          if (staked === 0n && earned === 0n) prepared.warnings.push('Nothing is staked or earned: exit would only spend gas.');
        }
        return prepared;
      },
    },
  ];
}
