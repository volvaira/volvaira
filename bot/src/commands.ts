// Member command replies: pure formatting + live API reads. When the API is unreachable the reply says so and links the page.
import { cfg, ADDR_URL, CHART_URL, PONS_BUY, X_URL, TG_URL } from './config.js';
import { actionText, getFeeds, getRimSample, getSpinlog, getSpinners, getStake, getStats, type Feed, type RimSample, type SpinEntry, type Spinner, type StakeStats, type Stats } from './api.js';
import { ago, code, esc, link, short, utc } from './format.js';

const page = (path: string) => link(cfg.site + path, 'volvaira.xyz' + path);
export const down = (path: string, what: string) => `Couldn't read ${what} from the Volvaira API right now. The live page: ${page(path)}`;

/** command menu (setMyCommands) in Volvaira words */
export const MENU: { command: string; description: string }[] = [
  { command: 'spin', description: 'Latest Spin log entry: /spin nvda' },
  { command: 'rimtest', description: 'Rim test: sample result + where to run yours' },
  { command: 'feeds', description: 'Chainlink stock feeds, live or paused' },
  { command: 'stake', description: 'VairaStake: staked, ETH funded and paid' },
  { command: 'verify', description: 'Check a Spin log roundId yourself' },
  { command: 'hub', description: 'Every feature with its live proof' },
  { command: 'ca', description: '$VAIRA contract address' },
  { command: 'links', description: 'Official links' },
  { command: 'hazards', description: 'Risks and how to stay safe' },
  { command: 'nudge', description: 'Send an idea or bug to the dev' },
  { command: 'flag', description: 'Reply to a message to flag it' },
  { command: 'rules', description: 'The Wheel code (chat rules)' },
  { command: 'help', description: 'What the agent can do' },
];

export const HELP = [
  '<b>Volvaira</b> · paper wheel-strategy spinners on Robinhood Chain stock tokens, priced from Chainlink feeds.',
  '',
  '/spin &lt;spinner&gt; · latest Spin log entry (nvda, tsla, spy)',
  '/rimtest · sample Rim test + where to run yours',
  '/feeds · Chainlink stock feeds, live or paused',
  '/stake · VairaStake numbers',
  '/verify · check a Spin log roundId yourself',
  '/hub · every feature with its proof',
  '/ca · $VAIRA contract · /links · official links',
  '/hazards · risks and staying safe · /rules · the Wheel code',
  '/nudge &lt;text&gt; · idea or bug for the dev · /flag · reply to a message to flag it',
  '',
  `Web: ${link(cfg.site, 'volvaira.xyz')} · X: ${link(X_URL, '@volvaira')}`,
  `Questions here are answered by the Volvaira agent (@${cfg.agentUsername}), an AI agent run by the team; the dev reads along. Admins never DM first. Times are UTC.`,
].join('\n');

export function caMsg(ca = cfg.ca): string {
  if (!ca) return 'The $VAIRA CA posts at launch, only from the pinned post and volvaira.xyz. Any address you see before that is not ours.';
  return [`$VAIRA CA: ${code(ca)}`, `${link(ADDR_URL(ca), 'Blockscout')} · ${link(CHART_URL(ca), 'Chart')} · ${link(PONS_BUY(ca), 'Pons')}`, `Only this address. Also on ${page('/token')}.`].join('\n');
}

export function linksMsg(ca = cfg.ca): string {
  return [
    `Web: ${link(cfg.site, 'volvaira.xyz')} · Spin desk: ${page('/desk')}`,
    `Hub (proof of every feature): ${page('/hub')}`,
    `X: ${link(X_URL, 'x.com/volvaira')} · Telegram: ${link(TG_URL, 't.me/volvaira')}`,
    ca ? `Chart: ${link(CHART_URL(ca), 'DexScreener')} · CA: /ca` : 'CA: posts at launch (pinned post + volvaira.xyz)',
  ].join('\n');
}

export const HAZARDS = [
  '<b>Hazards</b>',
  'Paper only: options are synthetic and premiums are modeled with Black-Scholes. No real order is placed anywhere, and Rim test results are past replays, not forecasts.',
  'The contracts are not audited by a third party. Staking pays only the ETH the team actually sends from creator fees; it can be zero.',
  '24/5 feeds pause outside market hours; spinners do not sell options while a feed is paused.',
  `The only $VAIRA CA is in the pinned post and on ${page('/token')}. We never DM first, never ask for keys or seed phrases, and nobody needs to "validate" a wallet. Nothing here is financial advice.`,
].join('\n');

/** spinner argument → id: "nvda" → nvda-conservative, exact ids pass through */
export function resolveSpinner(arg: string, house: { id: string; symbol?: string }[]): string | null {
  const a = arg.trim().toLowerCase().replace(/^@/, '');
  if (!a) return null;
  const exact = house.find((h) => h.id === a);
  if (exact) return exact.id;
  const pre = house.find((h) => h.id.startsWith(a) || (h.symbol ?? '').toLowerCase().startsWith(a));
  if (pre) return pre.id;
  return /^[a-z0-9-]{3,64}$/.test(a) ? a : null;
}

export function entryHtml(e: SpinEntry, name?: string, now = Date.now()): string {
  const bits = [
    `<b>${esc(name || e.spinner)}</b> · ${esc(e.ticker || e.symbol)} · ${esc(actionText(e.action))}`,
    `${esc(utc(e.at))} (${esc(ago(e.at, now))}) · price ${esc(e.price?.toFixed?.(2) ?? e.price)}${e.strike ? ` · strike ${esc(e.strike.toFixed(2))}` : ''}${e.premiumTotal ? ` · premium $${esc(e.premiumTotal.toFixed(2))}` : ''}`,
    e.reason ? `Why: ${esc(e.reason)}${e.reasonModel ? ' (written by AI from the logged numbers)' : ''}` : '',
    `Chainlink round ${code(e.roundId)} on feed ${link(ADDR_URL(e.feed), short(e.feed))}`,
    `Paper only. Check it: ${page('/verify')}`,
  ];
  return bits.filter(Boolean).join('\n');
}

export async function spinMsg(arg: string): Promise<string> {
  let house: Spinner[];
  try { house = (await getSpinners()).house ?? []; } catch { return down('/verify', 'the Spin log'); }
  const ids = house.map((h) => h.id).join(', ');
  if (!arg.trim()) {
    try {
      const d = await getSpinlog(undefined, 1);
      const e = d?.entries?.[0];
      if (!e) return `No Spin log entries yet. House spinners: ${esc(ids)}. Watch them on ${page('/verify')}.`;
      return entryHtml(e, house.find((h) => h.id === e.spinner)?.name) + `\n\nOne spinner: /spin nvda · /spin tsla · /spin spy`;
    } catch { return down('/verify', 'the Spin log'); }
  }
  const id = resolveSpinner(arg, house);
  if (!id) return `Send it like this: <code>/spin nvda</code>. House spinners: ${esc(ids)}.`;
  try {
    const d = await getSpinlog(id, 1);
    const e = d?.entries?.[0];
    if (!d) return `No spinner called ${code(id)}. House spinners: ${esc(ids)}.`;
    if (!e) return `${esc(d.name || id)} has no Spin log entry yet. It ticks every hour.`;
    return entryHtml(e, d.name);
  } catch { return down('/verify', 'the Spin log'); }
}

export function rimtestHtml(r: RimSample | null): string {
  const run = `Run your own rules on the Spin desk (${page('/desk')}): pick a stock feed, set put and call strikes, tenor, size and breaker, then Rim test it against real Chainlink rounds.`;
  if (!r) return run;
  const s = r.summary; const q = r.request;
  const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
  return [
    `<b>Rim test sample</b> · ${esc(q.symbol)}, last ${esc(q.days)} days, puts ${esc(q.rules.putOtmPct)}% / calls ${esc(q.rules.callOtmPct)}% out of the money, ${esc(q.rules.tenorDays)}-day tenor`,
    `Wheel ${esc(pct(s.wheel.returnPct))} (max drawdown ${esc(s.wheel.maxDrawdownPct.toFixed(1))}%) · hold ${esc(pct(s.hold.returnPct))} · cash 0%`,
    `Premiums $${esc(s.premiumsCollected.toFixed(2))} · assigned ${esc(s.assignments)} · called away ${esc(s.calledAway)}${s.breakerHit ? ' · breaker hit' : ''}`,
    '<i>Paper replay of the past, not a forecast.</i>',
    run,
  ].join('\n');
}
export async function rimtestMsg(): Promise<string> {
  try { return rimtestHtml(await getRimSample()); } catch { return rimtestHtml(null); }
}

export function feedsHtml(f: Feed[], now = Date.now()): string {
  const live = f.filter((x) => !x.paused); const paused = f.length - live.length;
  const rows = live.slice(0, 8).map((x) => `▪ <b>${esc(x.id)}</b> ${esc(x.price.toFixed(2))} · round ${esc(ago(x.updatedAt, now))}`);
  return [
    `<b>Chainlink stock feeds</b> · ${esc(f.length)} total, ${esc(live.length)} live, ${esc(paused)} paused (24/5 feeds pause outside market hours)`,
    ...rows,
    live.length > 8 ? `…and ${live.length - 8} more` : '',
    `All feeds with roundIds: ${page('/desk')}`,
  ].filter(Boolean).join('\n');
}
export async function feedsMsg(): Promise<string> {
  try { return feedsHtml(await getFeeds()); } catch { return down('/desk', 'the feeds'); }
}

export function stakeHtml(s: StakeStats): string {
  if (!s.deployed) return [
    '<b>VairaStake</b> · not open yet',
    'Staking opens about one hour after launch, when VairaStake is deployed. Its address will appear on volvaira.xyz/stake.',
    'How it works: stakers are paid in ETH funded by hand from creator fees (target 10%). Each funding is streamed over about one hour once at least 1,000,000 VAIRA is staked. No lock, no fixed amount or schedule.',
  ].join('\n');
  return [
    `<b>VairaStake</b> · ${link(ADDR_URL(s.address!), short(s.address!))}`,
    `Staked: ${esc(s.totalStaked)} VAIRA${s.thresholdMet === false ? ` (stream starts at ${esc(s.minTotalStake)})` : ''}`,
    `ETH funded: ${esc(s.totalFundedEth)} in ${esc(s.fundings)} funding(s)${s.lastFundedAt ? `, last ${esc(utc(s.lastFundedAt))}` : ''}`,
    `ETH paid to stakers: ${esc(s.totalPaidToStakersEth)}${s.stream?.active ? ` · streaming now, ${esc(s.stream.ethPerHour)} ETH/h` : ''}`,
    `Funded by hand from creator fees; it can be zero. Stake or claim: ${page('/stake')}`,
  ].join('\n');
}
export async function stakeMsg(): Promise<string> {
  try { return stakeHtml(await getStake()); } catch { return down('/stake', 'VairaStake'); }
}

export const VERIFY = [
  '<b>Check a Spin log entry yourself</b>',
  'Every decision lists a Chainlink feed and a roundId. Read that round straight from the chain and compare the price:',
  `<code>cast call &lt;feed&gt; "getRoundData(uint80)(uint80,int256,uint256,uint256,uint80)" &lt;roundId&gt; --rpc-url https://robinhood-rpc.publicnode.com</code>`,
  `Or open the feed on Blockscout. Walkthrough and the latest entries: ${link(cfg.site + '/verify', 'volvaira.xyz/verify')}. Latest entry here: /spin`,
].join('\n');

export function hubHtml(s: Stats): string {
  return [
    '<b>The Hub</b> · live numbers from the Volvaira API',
    `Feeds: ${esc(s.feeds.total)} (${esc(s.feeds.live)} live) · house spinners ${esc(s.spinners.house)} · paper spinners ${esc(s.spinners.paper)}`,
    `Spin log entries: ${esc(s.spinners.spinLogEntries)} · Rim tests run: ${esc(s.rimtests)}`,
    `VairaStake: ${s.stake?.deployed ? `live, ${esc(s.stake.totalFundedEth ?? '0')} ETH funded` : 'opens about one hour after launch'} · $VAIRA: ${s.ca ? 'live, /ca' : 'not launched yet'}`,
    `Every feature with its proof: ${page('/hub')}`,
  ].join('\n');
}
export async function hubMsg(): Promise<string> {
  try { return hubHtml(await getStats()); } catch { return down('/hub', 'the numbers'); }
}
