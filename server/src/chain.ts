// viem public client for eth_call (latestRoundData, getRoundData, VairaStake views). Read-only.
import { createPublicClient, defineChain, http, type Chain, type PublicClient } from 'viem'
import type { Config } from './config.ts'

export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as const

export function chainFor(cfg: Pick<Config, 'chainId' | 'networkName' | 'rpcUrl' | 'explorer'>): Chain {
  return defineChain({
    id: cfg.chainId,
    name: cfg.networkName,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [cfg.rpcUrl] } },
    blockExplorers: { default: { name: 'Blockscout', url: cfg.explorer } },
    contracts: { multicall3: { address: MULTICALL3 } },
  })
}

export function publicClient(cfg: Config): PublicClient {
  return createPublicClient({ chain: chainFor(cfg), transport: http(cfg.rpcUrl, { timeout: 25_000, retryCount: 2 }) }) as PublicClient
}
