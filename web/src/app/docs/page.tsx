import Link from 'next/link';
import { meta } from '@/lib/meta';
import { STAKE_COPY } from '@/lib/config';
import { Code } from '@/components/Code';

export const metadata = meta('Docs', 'How to use Volvaira: the Spin desk, Rim tests, spinners, the Spin log, staking, the AI helpers, the API and MCP. Limits and Hazards included.', '/docs');

export default function Docs() {
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">Docs</div>
          <h1>How Volvaira works, and where it stops.</h1>
          <p>Short pages, real limits. Everything described here can be tried on the <Link href="/desk">Spin desk</Link> or through the API.</p>
        </div>
      </section>
      <section className="sec--tight">
        <div className="wrap prose">
          <h2 id="wheel">The wheel</h2>
          <p>A spinner holds cash or shares of one stock token, on paper. With cash it sells a cash-secured put below spot; with shares it sells a covered call above spot. At expiry the option settles at the first Chainlink round at or after the expiry time: a put below its strike is assigned (shares bought at the strike), a call above its strike is called away (shares sold at the strike). Otherwise it expires and the premium is kept.</p>
          <h2 id="rules">Rules</h2>
          <ul>
            <li><strong>Put strike</strong>, % below spot (0–50). <strong>Call strike</strong>, % above spot (0–50).</li>
            <li><strong>Tenor</strong>, days to expiry (1–60). <strong>Size</strong>, starting notional in USD, all cash secured (100 – 10,000,000).</li>
            <li><strong>Breaker</strong>, max drawdown % from the equity peak (1–90). When it trips, the spinner sells no new options.</li>
            <li><strong>Vol window</strong>, days of daily feed samples for realized volatility (5–120).</li>
          </ul>
          <h2 id="pricing">Premiums</h2>
          <p>Synthetic options modeled with Black-Scholes, interest rate 0. Volatility is the realized volatility of daily samples of the Chainlink feed (24/5 feeds: samples inside the window only, annualized with 252; 24/7 feeds: 365). Open options are marked to the same model with the volatility fixed at entry. This is a model, not a market quote.</p>
          <h2 id="feeds">Feeds and hours</h2>
          <p>Each stock token uses its Chainlink USD feed on Robinhood Chain (4663). Most are 24/5: paused outside Sunday 20:00 – Friday 20:00 New York time and on NYSE holidays. NVDA, TSLA, GOOGL and SNDK also have 24/7 feeds (ids ending in -247), with history from 2026-11-06; the 24/5 feeds go back to 2026-06-22. A spinner sells nothing while its feed is paused or its last round is older than 36 hours.</p>
          <h2 id="rimtest">Rim test</h2>
          <p>A replay of the rules every hour over the real feed history, with the same engine the live spinners use. It returns the equity curve against holding the token and against cash, and every decision with the roundId it used. Give the same <code>end</code> and you get the same result.</p>
          <h2 id="spinners">Spinners and the Spin log</h2>
          <p>Three house spinners and any paper spinner launched from the desk tick once an hour on live data. Every decision is appended to the Spin log with the feed address and roundId. Launching needs no login; keep the spinner id to read its log. Launches are rate-limited per IP.</p>
          <h2 id="ai">AI helpers</h2>
          <ul>
            <li><strong>Describe your wheel.</strong> Type the strategy in plain English (max 400 characters). A model fills the rule fields; the server validates each value against the limits above, clamps or drops what is out of range, and lists what it could not map. You review, run a Rim test, then launch.</li>
            <li><strong>Reasons in the Spin log.</strong> House-spinner entries carry a 1–2 sentence reason written by a model right after the tick, from the logged numbers only; text that contains any number not in the entry is discarded. Paper spinners get one on demand with the Why? button. These are labeled &quot;Reason written by AI from the logged numbers&quot;. The engine&apos;s own note stays next to it.</li>
            <li>The model does not trade, decide or predict prices. Without a model key on the server both helpers answer &quot;AI is off&quot;; there is a per-IP limit and a daily global cap.</li>
          </ul>
          <h2 id="stake">Staking</h2>
          <p>{STAKE_COPY} VairaStake is deployed about one hour after launch; the <Link href="/stake">Stake</Link> page reads it once its address is set.</p>
          <h2 id="api">API</h2>
          <p>No key. Full spec: <a href="/openapi.json">openapi.json</a>. Agents: <a href="/llms.txt">llms.txt</a>, <a href="/.well-known/agent-card.json">agent card</a>.</p>
          <Code>{'curl -s https://volvaira.xyz/api/feeds\ncurl -s https://volvaira.xyz/api/spinners\ncurl -s "https://volvaira.xyz/api/spinlog?spinner=spy-steady&limit=10"\ncurl -s https://volvaira.xyz/api/stake'}</Code>
          <div style={{ height: 12 }} />
          <Code>{`curl -s -X POST https://volvaira.xyz/api/rimtest -H 'content-type: application/json' \\\n  -d '{"symbol":"SPY","days":60,"rules":{"putOtmPct":3,"callOtmPct":3,"tenorDays":14,"breakerPct":15}}'`}</Code>
          <h2 id="mcp">MCP</h2>
          <p>Read-only MCP with six tools: feeds, rimtest, spinners, spinlog, stake, compose. Streamable HTTP at <code>https://volvaira.xyz/mcp</code>, or one stdio file: <a href="/mcp/volvaira-mcp.mjs">volvaira-mcp.mjs</a> (<a href="/mcp/volvaira-mcp.mjs.sha256">sha256</a>).</p>
          <Code>{'{ "mcpServers": { "volvaira": { "command": "node", "args": ["/path/to/volvaira-mcp.mjs"] } } }'}</Code>
          <h2 id="hazards">Hazards</h2>
          <ul>
            <li><strong>Paper only.</strong> No order is placed anywhere. Results are simulated.</li>
            <li><strong>Synthetic options.</strong> Premiums come from a model with r = 0 and realized volatility; real option prices would differ, often a lot.</li>
            <li><strong>Feed gaps.</strong> 24/5 feeds pause on weekends and holidays; settlement waits for the next round, which can be far from the expiry time.</li>
            <li><strong>Contract not third-party audited.</strong> VairaStake had an internal review only.</li>
            <li><strong>Payouts only from what is funded.</strong> Staker ETH is sent by hand from creator fees (target 10%). It can be small or zero. No fixed amount or schedule.</li>
            <li><strong>Queued ETH.</strong> ETH funded while less than 1,000,000 $VAIRA is staked waits in a queue. It stays in the contract if total stake never reaches that again; no admin can move it.</li>
            <li><strong>AI text.</strong> Model-written rules and reasons can be wrong. Rules are checked against the limits; reasons are checked for numbers not in the log. Always review before launching.</li>
          </ul>
        </div>
      </section>
    </>
  );
}
