// Volvaira server entry: node --experimental-strip-types src/main.ts   (env: see .env.example)
import { serve } from '@hono/node-server'
import { mkdirSync } from 'node:fs'
import { loadConfig } from './config.ts'
import { publicClient } from './chain.ts'
import { createRounds, SYMBOLS } from './rounds.ts'
import { createFeeds } from './feeds.ts'
import { createSpinners, HOUSE } from './spinners.ts'
import { createStake } from './stake.ts'
import { createFees } from './fees.ts'
import { createApp } from './app.ts'
import { createAi } from './ai.ts'

export async function start(env: NodeJS.ProcessEnv = process.env) {
  const cfg = loadConfig(env)
  mkdirSync(cfg.dataDir, { recursive: true })
  const log = (m: string) => console.log(m)
  const pub = publicClient(cfg)
  const rounds = createRounds({ pub, dataDir: cfg.dataDir, maxAgeMs: cfg.historyMaxAgeMs, log })
  const feeds = createFeeds({ cfg, pub, rounds })
  const ai = createAi({ apiKey: cfg.openrouterKey, model: cfg.openrouterModel, dailyCap: cfg.aiDailyCap, dataDir: cfg.dataDir, referer: `https://${cfg.site}` })
  const spinners = createSpinners({ dataDir: cfg.dataDir, rounds, ai, log })
  const stake = createStake({ cfg, pub })
  const fees = createFees({ cfg, pub })
  const app = createApp({ cfg, feeds, rounds, spinners, stake, ai, fees })
  const server = serve({ fetch: app.fetch, port: cfg.port, hostname: cfg.host })
  console.log(`Volvaira API → http://${cfg.host}:${cfg.port}  chain ${cfg.chainId}  rpc ${cfg.rpcUrl}`)
  console.log(`  stake ${cfg.stakeAddress ?? 'not set'}  token ${cfg.tokenAddress ?? 'not set (ca: null)'}  ai ${ai.active ? `on (${cfg.openrouterModel}, cap ${cfg.aiDailyCap}/day)` : 'off'}`)
  // Warm the history of the house spinners first, then every other feed (one at a time, cached to disk).
  ;(async () => {
    const order = [...new Set([...HOUSE.map((h) => SYMBOLS.find((s) => s.id === h.symbol)!.feed), ...SYMBOLS.map((s) => s.feed)])]
    for (const [i, f] of order.entries()) {
      try { await rounds.history(f) } catch (e) { log(`history ${f} failed: ${(e as Error).message}`) }
      if (i === HOUSE.length - 1 && cfg.spinLoop) spinners.start()
    }
    log('history warm-up done')
  })()
  const stop = () => { spinners.stop(); server.close(); process.exit(0) }
  process.once('SIGINT', stop); process.once('SIGTERM', stop)
  return { app, server, cfg }
}

if (import.meta.url === `file://${process.argv[1]}`) start().catch((e) => { console.error(e.message || e); process.exit(1) })
