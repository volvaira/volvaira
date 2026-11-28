// All configuration comes from the environment (see .env.example). The server only reads the chain;
// no key is needed or read.
import { getAddress, type Address } from 'viem'

export interface Config {
  port: number
  host: string
  chainId: number
  networkName: string
  rpcUrl: string
  explorer: string
  sourcify: string
  publicUrl: string
  site: string
  dataDir: string
  trustProxy: boolean
  /** Feed history is refreshed when older than this, ms. */
  historyMaxAgeMs: number
  /** latestRoundData / stake reads cache, ms. */
  cacheMs: number
  stakeAddress: Address | null
  tokenAddress: Address | null
  apiPerMinute: number
  rimtestPerMinute: number
  spinnersPerHour: number
  maxUserSpinners: number
  /** OpenRouter key for the AI helpers (compose, reasons). null = AI is off. Never logged. */
  openrouterKey: string | null
  openrouterModel: string
  aiDailyCap: number
  aiPerHour: number
  /** 0 = do not run the hourly spinner loop (tests). */
  spinLoop: boolean
}

export const addr = (v: string | undefined, name: string): Address | null => {
  if (!v) return null
  if (!/^0x[0-9a-fA-F]{40}$/.test(v)) throw new Error(`${name} is not an address: ${v}`)
  return getAddress(v)
}
const num = (v: string | undefined, d: number, name: string) => {
  if (v == null || v === '') return d
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a non-negative number: ${v}`)
  return n
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = num(env.PORT, 4276, 'PORT')
  return {
    port,
    host: env.HOST || '127.0.0.1',
    chainId: num(env.CHAIN_ID, 4663, 'CHAIN_ID'),
    networkName: env.NETWORK_NAME || 'Robinhood Chain',
    rpcUrl: env.RPC_URL || 'https://robinhood-rpc.publicnode.com',
    explorer: (env.EXPLORER_URL || 'https://robinhoodchain.blockscout.com').replace(/\/$/, ''),
    sourcify: (env.SOURCIFY_URL || 'https://repo.sourcify.dev').replace(/\/$/, ''),
    publicUrl: (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, ''),
    site: env.SITE || 'volvaira.xyz',
    dataDir: env.DATA_DIR || 'data',
    trustProxy: env.TRUST_PROXY === '1',
    historyMaxAgeMs: num(env.HISTORY_MAX_AGE_MS, 120_000, 'HISTORY_MAX_AGE_MS'),
    cacheMs: num(env.CACHE_MS, 15_000, 'CACHE_MS'),
    // Empty until VairaStake is deployed (about one hour after launch); golive.sh sets it.
    stakeAddress: addr(env.STAKE_ADDRESS, 'STAKE_ADDRESS'),
    tokenAddress: addr(env.TOKEN_ADDRESS, 'TOKEN_ADDRESS'),
    apiPerMinute: num(env.RATE_API_PER_MINUTE, 120, 'RATE_API_PER_MINUTE'),
    rimtestPerMinute: num(env.RATE_RIMTEST_PER_MINUTE, 12, 'RATE_RIMTEST_PER_MINUTE'),
    spinnersPerHour: num(env.RATE_SPINNERS_PER_HOUR, 5, 'RATE_SPINNERS_PER_HOUR'),
    maxUserSpinners: num(env.MAX_USER_SPINNERS, 1000, 'MAX_USER_SPINNERS'),
    openrouterKey: env.OPENROUTER_API_KEY?.trim() || null,
    openrouterModel: env.OPENROUTER_MODEL || 'anthropic/claude-haiku-5.5',
    aiDailyCap: num(env.AI_DAILY_CAP, 500, 'AI_DAILY_CAP'),
    aiPerHour: num(env.RATE_AI_PER_HOUR, 20, 'RATE_AI_PER_HOUR'),
    spinLoop: env.SPIN_LOOP !== '0',
  }
}
