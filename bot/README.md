# Volvaira group agent (@volvairabot)

The official agent for **t.me/volvaira** (forum group with topics). Public text says "agent", never "bot" (only the handle @volvairabot ends in -bot; a test scans every template). `DRY_RUN=1` is the code default.

## Names (Volvaira vocabulary)
| Function | Name here |
|---|---|
| Rules message (pinned) | **The Wheel code** (`rules.txt`) |
| Dev greeting (pinned) | **From the hub** (`greeting.txt`) |
| Feedback command | **/nudge** `<idea or bug>` |
| Report a message | **/flag** (reply) |
| Safety / risks | **/hazards** |
| Latest decision | **/spin** `<nvda\|tsla\|spy\|spinner id>` (Spin log entry with Chainlink roundId) |
| Backtest | **/rimtest** (sample Rim test + link to the Spin desk) |
| Feeds / staking / proof | **/feeds**, **/stake**, **/verify**, **/hub** |
| "Shipped" list + post | **Now spinning** (`config/spinning.json`, post title "Now spinning: …") |
| "Latest shipped" line | **Latest on the Wheel: …** |
| Buy alert | **$VAIRA buy** / **$VAIRA heavy buy** (10× minimum) |
| Reflex aliases | /start /help /ca /links /rules, `/id` (private), `/ban` (admins) |

## Topics (forum, created 28-11-2026)
Ids live in `topics.json` in the agent's data dir (`{"announce":284,"alerts":287,"spindesk":290,"hazards":292,"offwheel":295}`), re-read every minute by `topic()` in `src/config.ts`; a missing id falls back to General. Each topic has a pinned opener.
| Topic | id | Use | Who posts |
|---|---|---|---|
| **The Wheel** (General, renamed) | 1 | main chat, join welcome, rules | everyone |
| **Hub dispatch** | 284 | X → TG mirror posts, Now spinning (`announce`) | agent + admins (closed) |
| **Fills · $VAIRA buys** | 287 | buy alerts (`alerts`) | agent (closed) |
| **Spin desk** | 290 | /spin /rimtest /verify with the agent | everyone |
| **Hazards & ideas** | 292 | bugs, ideas, /nudge | everyone |
| **Off the wheel** | 295 | memes, off-topic | everyone |

## What it does
- **Join check**: new member muted, "I'm human, let me in" button for 5 min, then a welcome that deletes itself; no tap = removed.
- **Rejected at the door** (ban on join): names posing as staff (Dev, Admin, Owner, Founder, CEO, Support, Mod, Team, Official…), using the Volvaira name, or selling promo (Promo, Marketing, KOL, Influencer, Sales, Listing, Trending, Votes…).
- **Moderation in code** (never the LLM), after NFKC + look-alike + zero-width normalization: promo / listing / vote sellers / "DM me" / shill / outside links / forwards → delete + warning that deletes itself after 60 s; **2nd within 24 h = ban**. **Scam = instant ban**. Staff / project-name impersonation = removed + ban. Same line 3× in 2 h = deleted. Admins, anonymous admins and real commands are never touched.
- **Quick replies** (no LLM): `X`, `CA`, `web`, `chart`, `links`, `tg`. Before launch, CA → "The $VAIRA CA posts at launch, only from the pinned post and volvaira.xyz."
- **Brain**: OpenRouter (`OPENROUTER_MODEL`, default `anthropic/claude-haiku-5.5`) with tools over the Volvaira API (`/api/feeds`, `/api/spinners`, `/api/spinlog`, `/api/stake`, `/api/stats`, `/dashboard.json`, `/llms.txt`). Speaks only when mentioned, replied to, asked about the project, asked "dev active?", or given feedback. 1 reply / member / 20 s, ≤ 40 / hour.
- **"Dev active?" / "are you a bot?"** answered by code with live proof: last Spin log tick ("43 min ago", spinner, action, roundId) + latest live Now-spinning item + links. API down → still "the dev is active" + Hub link, and the owner gets a DM.
- **Guard** on every LLM answer: no price/return/APY/payout promises, no launch or listing dates, no team wallets (only the CA and addresses from facts/tools), no "DM me/us", no tax talk, no outside links, no invented volvaira.xyz pages, never claims to be human, "bot" → "agent". Unsafe → fixed honest line.
- **Feedback**: `/nudge` and complaint words in chat → `data/feedback.jsonl` + DM to `VOLVAIRA_OWNER_IDS` (max 5 per member per day).
- **Agenda** `config/agenda.json`: dated notes said as written (pre-launch: no date, CA at launch; staking ~1 h after launch). Expired items drop out.
- **Now spinning** `config/spinning.json`: seeded from the web `/shipped` page and checked against the local API 28-11. `live` = confirmed; `pending` = AI Spin log reasons (none logged yet) and VairaStake (not deployed). First run seeds without posting; later new `live` ids are posted once.
- **Buy alerts**: off until `VOLVAIRA_CA` is set; Pons API trades; team wallets (`VOLVAIRA_HIDE_WALLETS` + launch deployer + fee recipient) never shown.
- **X → TG mirror**: `tg-schedule.json` queue (same text/media/minute as X); > 30 min late = skipped.
- **Logs**: `data/chat-log.jsonl` (every message in, every write out, every delete/ban with reason, guard rejections), rotated at 20 MB.

## Owner steps (Telegram, by hand)
1. Group → Administrators → add **@volvairabot** as admin with **Delete messages, Ban users, Pin messages, Change group info**.
2. In the same screen turn **Remain anonymous OFF** for the agent, so its messages show as @volvairabot.
3. Privacy mode: the agent currently has `can_read_all_group_messages=false`. Making it admin (step 1) lets it see all messages; otherwise BotFather → `/setprivacy` → Disable.
4. Open a private chat with @volvairabot, press Start, send **/id**; put the number in `VOLVAIRA_OWNER_IDS` (env). Your own dev account should also be a group admin (non-admin "Dev" names get removed).
5. Post `rules.txt` and `greeting.txt` from your account and pin them (rules first). At launch, edit rule 8 to add the CA.
6. Profile (optional, once): `npm run build && node dist/scripts/profile.js` shows the texts; `APPLY=1 node dist/scripts/profile.js` sets commands, short description, description and the photo (`assets/avatar.jpg`, not included in this repo). Not run yet.
7. Group profile: title "Volvaira · $VAIRA chat", description (what it is, volvaira.xyz, x.com/volvaira, "CA: pinned post. Admins never DM first."), photo = avatar.

## Run locally (DRY RUN)
```
npm ci && npm test                     # 41 tests: §5 spam list, must-pass list, replies, guard, "bot" word scan
npm run build && node dist/src/main.js # DRY_RUN=1 default: reads Telegram, logs every write to data/chat-log.jsonl, sends nothing
npm run samples                        # 20 sample answers with the live LLM (≤ 20 calls) → SAMPLES.md (git-ignored)
node dist/scripts/one.js "is it safe?" # one message through the live brain
```
Token: `VOLVAIRA_TG_TOKEN` or `~/.volvaira/telegram-bot.token`; OpenRouter: `OPENROUTER_API_KEY` or `OPENROUTER_KEY_FILE`. Neither is ever printed or logged.

## Deploy
Build with `npm run build`, run `node dist/src/main.js` under a process manager (for example a systemd unit) with the env vars above. Keep the token and OpenRouter key in a mode-600 env file, never in the repo. Going live = `DRY_RUN=0`.

At launch: set `VOLVAIRA_CA` (+ `VOLVAIRA_HIDE_WALLETS`) in env, update `config/agenda.json`, restart. When an item is confirmed live, flip it to `"live"` in `config/spinning.json` (one post each).

## Files
`src/` main, config, chatlog (dry run + log), join, moderate, admin, community, commands, llm (brain + guard), api, agenda, spinning, buys, tgposts · `test/` · `scripts/samples.ts`, `scripts/profile.ts`, `scripts/one.ts` · `config/agenda.json`, `config/spinning.json` · `rules.txt`, `greeting.txt`.
