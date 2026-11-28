// VairaFeeSplitter reads: the coin's creator-fee recipient since 28 Nov 2026. Every harvest() splits new fees:
// 10% to VairaStake (streamed to stakers), 90% to the project owner. Totals are read from the contract itself.
import { formatEther, parseAbi, getAddress, type Address, type PublicClient } from 'viem'
import type { Config } from './config.ts'

export const SPLITTER: Address = '0x2015175285c88281A2434F36F5d1756c9aF8ac8a'
const ABI = parseAbi([
  'function totalHarvested() view returns (uint256)',
  'function totalToStake() view returns (uint256)',
  'function totalToOwner() view returns (uint256)',
  'function pending() view returns (uint256)',
  'function stakeOwed() view returns (uint256)',
  'function ownerOwed() view returns (uint256)',
  'function stake() view returns (address)',
])
const CURVE_ABI = parseAbi(['function creatorTaxBalance() view returns (uint256)'])
const CURVE: Address = '0x6b7a01a0715d92f3633075a93e6c5d8050970d46'

export function createFees(d: { cfg: Config; pub: PublicClient; now?: () => number }) {
  const { cfg, pub } = d
  const now = d.now || Date.now
  let cache: { at: number; v: unknown } | null = null
  async function read() {
    const r = <T>(functionName: string) => pub.readContract({ address: SPLITTER, abi: ABI, functionName: functionName as never }) as Promise<T>
    const [h, s, o, p, so, oo, st] = await Promise.all([r<bigint>('totalHarvested'), r<bigint>('totalToStake'), r<bigint>('totalToOwner'), r<bigint>('pending'), r<bigint>('stakeOwed'), r<bigint>('ownerOwed'), r<Address>('stake')])
    let onCurve = 0n
    try { onCurve = (await pub.readContract({ address: CURVE, abi: CURVE_ABI, functionName: 'creatorTaxBalance' })) as bigint } catch {}
    const block = await pub.getBlock()
    const e = (x: bigint) => formatEther(x)
    return {
      chainId: cfg.chainId,
      splitter: SPLITTER,
      stake: getAddress(st),
      split: { stakePct: 10, ownerPct: 90 },
      totalHarvestedEth: e(h),
      toStakersEth: e(s + so),
      toOwnerEth: e(o + oo),
      waitingEth: e(p + onCurve),
      harvest: 'Anyone can call harvest(); a keeper calls it every hour at :05 UTC.',
      since: '2026-11-28T16:20:00Z',
      block: Number(block.number),
      readAt: new Date(Number(block.timestamp) * 1000).toISOString(),
      links: {
        splitter: `${cfg.explorer}/address/${SPLITTER}`,
        sourcify: `https://sourcify.dev/server/repo-ui/${cfg.chainId}/${SPLITTER}`,
      },
    }
  }
  return {
    async stats() {
      if (cache && now() - cache.at < 30_000) return cache.v
      const v = await read()
      cache = { at: now(), v }
      return v
    },
  }
}
