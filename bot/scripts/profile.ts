// One-time profile setup for @volvairabot through the Bot API: command menu, short description, description, profile photo.
// NOT run automatically. Review the texts below, then:
//   npm run build && APPLY=1 node dist/scripts/profile.js
// Without APPLY=1 it only prints what it would set. The token is read from VOLVAIRA_TG_TOKEN or ~/.volvaira/telegram-bot.token
// and never printed. Photo: assets/avatar.jpg (not in this repo; Telegram wants JPG for static photos).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MENU } from '../src/commands.js';

export const PROFILE = {
  // ≤ 120 characters: shown on the profile and in shared links
  short: 'The Volvaira agent: Spin log, Rim tests and stake numbers for the $VAIRA chat. AI agent run by the team.',
  // ≤ 512 characters: shown in the empty private chat
  long: [
    'The official Volvaira agent for t.me/volvaira, an AI agent run by the team.',
    '',
    'Volvaira runs paper wheel-strategy spinners on Robinhood Chain stock tokens, priced from Chainlink feeds.',
    '',
    '/spin latest Spin log entry · /rimtest · /feeds · /stake · /verify · /hub · /ca · /links · /nudge an idea or bug · /hazards',
    '',
    'Web: volvaira.xyz · X: @volvaira. We never DM first and never ask for keys.',
  ].join('\n'),
  photo: new URL('../../assets/avatar.jpg', import.meta.url),
};

async function main() {
  if (PROFILE.short.length > 120 || PROFILE.long.length > 512) throw new Error(`too long: short ${PROFILE.short.length}/120, long ${PROFILE.long.length}/512`);
  console.log(`short (${PROFILE.short.length}): ${PROFILE.short}\n\nlong (${PROFILE.long.length}):\n${PROFILE.long}\n\ncommands:\n${MENU.map((c) => `/${c.command} - ${c.description}`).join('\n')}\n\nphoto: ${fileURLToPath(PROFILE.photo)}`);
  if (process.env.APPLY !== '1') { console.log('\nDry: nothing set. APPLY=1 to apply.'); return; }
  const { Bot, InputFile } = await import('grammy');
  const { loadToken } = await import('../src/config.js');
  const bot = new Bot(loadToken());
  const me = await bot.api.getMe();
  if (me.username?.toLowerCase() !== 'volvairabot') throw new Error(`token belongs to @${me.username}, not @volvairabot`);
  await bot.api.setMyCommands(MENU);
  await bot.api.setMyShortDescription(PROFILE.short);
  await bot.api.setMyDescription(PROFILE.long);
  await bot.api.setMyProfilePhoto({ type: 'static', photo: new InputFile(readFileSync(PROFILE.photo), 'avatar.jpg') });
  console.log(`\n@${me.username}: commands, short description, description and photo set.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e.message); process.exit(1); });
