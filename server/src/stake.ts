// VairaStake reads (eth_call through Multicall3). Stakers are paid in ETH that is funded by hand from creator fees
// (target 10%) via fund() or a plain transfer; each funding is streamed pro rata over one hour.
// Before the contract exists (it is deployed about one hour after launch) every answer says so honestly.
import { formatEther, formatUnits, getAddress, type Address, type PublicClient } from 'viem'
import { ERC20, VAIRA_STAKE } from './abi.ts'
import { MULTICALL3 } from './chain.ts'
import type { Config } from './config.ts'

const iso = (sec: bigint) => (sec > 0n ? new Date(Number(sec) * 1000).toISOString() : null)

export const STAKE_MECHANIC = 'Stakers are paid in ETH: 10% of every creator fee, routed automatically by VairaFeeSplitter. Each funding is streamed over about one hour once at least 1,000,000 $VAIRA is staked; ETH funded below that waits in a queue. No admin, no lock, no fixed amount or schedule.'
export const NOT_OPEN = 'Staking opens about one hour after launch, when VairaStake is deployed. Its address will appear here.'

export function stakeLinks(cfg: Config, a: Address) {
  return {
    blockscout: `${cfg.explorer}/address/${a}`,
    sourcify: `https://sourcify.dev/server/repo-ui/${cfg.chainId}/${a}`,
    source: `${cfg.explorer}/address/${a}?tab=contract`,
  }
}

export function createStake(d: { cfg: Config; pub: PublicClient; now?: () => number }) {
  const { cfg, pub } = d
  const now = d.now || Date.now
  let cache: { at: number; v: unknown } | null = null

  function notDeployed() {
    return { deployed: false, chainId: cfg.chainId, address: null, message: NOT_OPEN, mechanic: STAKE_MECHANIC }
  }

  async function read() {
    const a = cfg.stakeAddress!
    const fns = ['token', 'totalStaked', 'totalFunded', 'fundings', 'lastFundedAt', 'totalPaidToStakers', 'stakerPot', 'queued', 'rewardRate', 'periodFinish', 'streaming', 'minTotalStake', 'STREAM', 'MIN_FUND'] as const
    const res = await pub.multicall({ allowFailure: true, multicallAddress: MULTICALL3, contracts: fns.map((f) => ({ address: a, abi: VAIRA_STAKE, functionName: f })) as never })
    const v: Record<string, unknown> = {}
    fns.forEach((f, i) => { const r = res[i] as { status: string; result?: unknown }; v[f] = r.status === 'success' ? r.result : null })
    if (v.totalStaked == null || v.token == null) throw new Error('VairaStake read failed')
    const block = await pub.getBlock()
    const ts = block.timestamp
    const token = getAddress(v.token as Address)
    let decimals = 18, symbol: string | null = null
    const tr = await pub.multicall({ allowFailure: true, multicallAddress: MULTICALL3, contracts: [{ address: token, abi: ERC20, functionName: 'decimals' }, { address: token, abi: ERC20, functionName: 'symbol' }] })
    if (tr[0].status === 'success') decimals = Number(tr[0].result)
    if (tr[1].status === 'success') symbol = String(tr[1].result)
    const big = (k: string) => (v[k] as bigint | null) ?? 0n
    const rate = big('rewardRate'), finish = big('periodFinish')
    const streaming = v.streaming === true
    const perHour = streaming ? (rate * 3600n) / 10n ** 36n : 0n
    const left = finish > ts ? ((finish - ts) * rate) / 10n ** 36n : 0n
    const tok = (x: bigint) => formatUnits(x, decimals)
    const envToken = cfg.tokenAddress
    return {
      deployed: true, chainId: cfg.chainId, address: a, links: stakeLinks(cfg, a),
      block: Number(block.number), blockTime: iso(ts),
      token: { address: token, symbol, decimals, link: `${cfg.explorer}/token/${token}` },
      tokenNote: envToken && getAddress(envToken) !== token ? 'warning: token() differs from the site TOKEN_ADDRESS' : null,
      mechanic: STAKE_MECHANIC,
      streamSec: Number(big('STREAM')),
      minFundEth: formatEther(big('MIN_FUND')),
      totalStaked: tok(big('totalStaked')), totalStakedRaw: big('totalStaked').toString(),
      minTotalStake: tok(big('minTotalStake')), minTotalStakeRaw: big('minTotalStake').toString(),
      thresholdMet: big('totalStaked') > 0n && big('totalStaked') >= big('minTotalStake'),
      totalFundedEth: formatEther(big('totalFunded')),
      fundings: Number(big('fundings')),
      lastFundedAt: iso(big('lastFundedAt')),
      totalPaidToStakersEth: formatEther(big('totalPaidToStakers')),
      stakerPotEth: formatEther(big('stakerPot')),
      queuedEth: formatEther(big('queued')),
      stream: { active: streaming, ethPerHour: formatEther(perHour), ethLeft: formatEther(left), periodFinish: iso(finish), rewardRateRaw: rate.toString() },
      source: 'eth_call on VairaStake (Multicall3) at the latest block',
      readAt: new Date(now()).toISOString(),
    }
  }

  async function stats() {
    if (!cfg.stakeAddress) return notDeployed()
    if (cache && now() - cache.at < Math.min(cfg.cacheMs, 10_000)) return cache.v
    const v = await read()
    cache = { at: now(), v }
    return v
  }

  async function of(user: string) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return { error: 'bad_address' }
    if (!cfg.stakeAddress) return notDeployed()
    const a = cfg.stakeAddress
    const u = getAddress(user)
    const res = await pub.multicall({ allowFailure: true, multicallAddress: MULTICALL3, contracts: [
      { address: a, abi: VAIRA_STAKE, functionName: 'stakedOf', args: [u] },
      { address: a, abi: VAIRA_STAKE, functionName: 'earned', args: [u] },
      { address: a, abi: VAIRA_STAKE, functionName: 'token' },
    ] })
    if (res[0].status !== 'success' || res[1].status !== 'success' || res[2].status !== 'success') throw new Error('VairaStake read failed')
    const token = res[2].result as Address
    let decimals = 18, balance: bigint | null = null, allowance: bigint | null = null
    const tr = await pub.multicall({ allowFailure: true, multicallAddress: MULTICALL3, contracts: [
      { address: token, abi: ERC20, functionName: 'decimals' },
      { address: token, abi: ERC20, functionName: 'balanceOf', args: [u] },
      { address: token, abi: ERC20, functionName: 'allowance', args: [u, a] },
    ] })
    if (tr[0].status === 'success') decimals = Number(tr[0].result)
    if (tr[1].status === 'success') balance = tr[1].result as bigint
    if (tr[2].status === 'success') allowance = tr[2].result as bigint
    const staked = res[0].result as bigint, earned = res[1].result as bigint
    return {
      deployed: true, address: a, user: u, token,
      staked: formatUnits(staked, decimals), stakedRaw: staked.toString(),
      earnedEth: formatEther(earned), earnedRaw: earned.toString(),
      walletBalance: balance == null ? null : formatUnits(balance, decimals), walletBalanceRaw: balance?.toString() ?? null,
      allowanceRaw: allowance?.toString() ?? null,
      readAt: new Date(now()).toISOString(),
    }
  }

  return { stats, of }
}
export type Stake = ReturnType<typeof createStake>
