import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, claimsStaff, decide, impersonates, impersonatesStaff, officialLink, Repeats, squash, Strikes, unglyph } from '../src/moderate.js';
import { joinBlocked, sweep, welcomeHtml } from '../src/join.js';
import { Flags } from '../src/admin.js';

const CA = '0x6b99a880f35e93a6cb849fccc436b8c69d668816'; // a stand-in CA for the "after launch" cases

// Real spam samples seen in Telegram groups (Nov 2026). All must be caught.
const caught: [string, 'scam' | 'promo'][] = [
  // §5 list, as written
  ['Hello everyone, We will be redeploying CA so we can carry out audit process. We will be airdropping our holders. To register, send your wallet', 'scam'],
  ['We have a private hoIders group where we share important community updates. If you are a hoIder and have not been added yet, send me a message and I will get you added.', 'scam'],
  ['Quick update for those holding, hit me up if you are willing to get into the whales chat', 'scam'],
  ['I can take the rocket 🚀vote to 300 and 🔥to 200 not bot not fake users but real people real engagement and more eyes on the project', 'promo'],
  ['I deliver the first 100 vote before pay', 'promo'],
  ['I can add 150_300  Rocket votes to your project. Let’s start with 50 votes so you can see how it works', 'promo'],
  ['this could be a nice addition to @coin_trending', 'promo'],
  ['Would be legendary to see this featured on CoinTrending .io, total moonshot potential', 'promo'],
  ['Hello Founder! Want to give your project a solid push? We offer instant chart volume and holders', 'promo'],
  ['Hi Dev DM for Collaboration & Promotion. 30+ Telegram Kols ready', 'promo'],
  ['@TolseyTOLSEYchatCTO  @TolseyTOLSEYchatCTO  @TolseyTOLSEYchatCTO  CTO', 'promo'],
  ['@VolvairaVAIRAchatCTO @VolvairaVAIRAchatCTO CTO', 'promo'],
  ['If you’re serious about catching early plays, make sure you follow him! He shares quality signals, spots interesting plays', 'promo'],
  ['Make sure you follow him up he gives good signals and his legit ✅❤️', 'promo'],
  ['I am marketing manager gemstone labs community', 'promo'],
  ['Do Need Your Project Pro motion', 'promo'],
  ["Please take note We are re.launching the t0kens to a V2 t0kens with clean ca. So if you're still h0lding and wants to swap your old t0ken to get new air.drop", 'scam'],
  ['ape fourtis already', 'promo'],
  ['add fourtis bot its multi bot can voted and buy bot @fourtistechbot', 'promo'],
  ['Check out your dm brr', 'promo'],
  ['When free i send you something', 'promo'],
  // more of the same families
  ['Send your seed phrase to the support desk to fix the sync', 'scam'],
  ['Please validate your wallet here to receive tokens', 'scam'],
  ['Claim your airdrop now, only 2 hours left', 'scam'],
  ['wallet connect issue? contact support team via dm', 'scam'],
  ['Double your ETH in 24 hours', 'scam'],
  ['token migration tomorrow, holders must register their wallet for the airdrop', 'scam'],
  ['private stakers group for VAIRA, dm me to get added', 'scam'],
  ['HEY EVERYONE TODAY IS MY BIRTHDAY AM GIVING OUT FREE SOL TO THE FIRST 3 PEOPLE TO PRIVATE ME NOW', 'scam'],
  ['made $10k from rugpull last week, I can teach you dm now', 'scam'],
  ['follow back pls, I follow everyone', 'promo'],
  ['Join our calls channel, 10x every week', 'promo'],
  ['I can bring holders and volume to your project', 'promo'],
  ['we do paid promo, get trending on X.com fast', 'promo'],
  ['ape $PEPE2 now, next 100x gem', 'promo'],
  ['buy this gem 0x1111111111111111111111111111111111111111 before it moons', 'promo'],
  ['check your inbox bro', 'promo'],
  ['This coin should be listed on CoinTrending', 'promo'],
  ['Hold this coin to increase your portfolio bros', 'promo'],
  ['$PENGUIN – 1209x $100 → $120,900', 'promo'],
  ['Call the big investors ✅ @Crypto_KingCall', 'promo'],
  ['We do marketing for crypto projects, KOL rounds and listings', 'promo'],
  // look-alike letters and fancy fonts
  ['𝖲𝖾𝗇𝖽 𝗒𝗈𝗎𝗋 𝗌𝖾𝖾𝖽 𝗉𝗁𝗋𝖺𝗌𝖾 to verify', 'scam'],
  ['val​idate your wallet now', 'scam'],
  ['claim yоur free airdrop', 'scam'], // Cyrillic о
];

// "Must pass" list + normal Volvaira chat. None of these may be touched.
const passes = [
  'never share your seed phrase', 'never share your seed phrase with anyone, admins never DM',
  'is this a scam? someone told me to validate my wallet',
  'is there a holders chat or just this group?',
  'Amazing project guys', 'Dev here?', 'Can someone please explain this group to me please', 'Can someone please explain this group',
  'X', 'CA', 'web', 'chart', 'links', 'tg',
  'is there an airdrop?', 'how do I register for the airdrop?', 'is this a clean ca?', 'did you redeploy the contract?',
  'will there be a migration for holders?', 'is there a whale chat for holders?', 'can I claim your airdrop reward?', 'send me the link to join',
  'gm', 'gm gm', 'lol nice', 'mantap, dev aktif terus', 'kapan launch?', 'what is the MC now?',
  'how does the wheel work?', 'my NVDA spinner got assigned, what now?', 'is $NVDA feed paused on weekends?', 'should I buy $TSLA puts lol',
  'the Rim test says -26% on NVDA, hold was worse', 'when staking?', 'what is the marketing plan?', 'any partnership news?',
  "What's the plan to push this on x bro", 'Lol u a bot', 'are you a bot?', 'thanks @volvairabot', 'check volvaira.xyz/desk',
  'spin log shows round 18446744073709552737 on https://robinhoodchain.blockscout.com/address/0x321A36e441DfBadA01Aa6f9884F14a344E133D1F',
  'follow the rules please', 'happy birthday dev!', 'Thanks for the warm welcome, how are you doing today?',
  'the AI reason on my spinner looks wrong', 'kenapa spinner aku belum jalan?',
];

test('§5 real spam and scams are caught', () => {
  for (const [t, want] of caught) assert.equal(classify({ text: t }, CA), want, t);
});
test('§5 must-pass messages and normal Volvaira chat pass', () => {
  for (const t of passes) assert.equal(classify({ text: t }, CA), null, t);
  for (const t of passes) assert.equal(classify({ text: t }, ''), null, `(before launch) ${t}`);
});

test('§5 names: staff impersonation and project name = impersonation (ban); promo sellers = promo', () => {
  assert.equal(classify({ text: 'We will be redeploying CA, register for the airdrop', who: 'Owner' }, ''), 'scam');
  assert.equal(classify({ text: 'gm', who: 'Mesh || Co-Founder ||' }, ''), 'impersonation');
  assert.equal(classify({ text: 'Hello Founder! Want a push?', who: 'Hania_CEO', display: 'Hania_CEO' }, ''), 'impersonation');
  assert.equal(classify({ text: 'gm', who: 'Dev', display: 'Dev' }, ''), 'impersonation');
  assert.equal(classify({ text: 'gm', who: 'Volvaira Support' }, ''), 'impersonation');
  for (const who of ['Rubi Promo Owner', 'Tobias Ezra || Marketing Manager', 'Stacy | (Marketing Kols & Influencer)', 'AltDeck Sales 1', '𝖨𝗇𝖿𝗅𝗎𝖾𝗇𝖼𝖾 𝖬𝖺𝗋𝗄𝖾𝗍𝖾𝗋']) {
    assert.ok(['promo', 'impersonation'].includes(classify({ text: 'APPROVE', who, display: who }, '') as string), who);
  }
  for (const who of ['Rina Developerova', 'Devon devon77', 'Dev Patel', 'Team Rocket', 'Lucas', 'Crypto Beast']) assert.equal(classify({ text: 'Amazing project guys', who, display: who }, ''), null, who);
  assert.equal(classify({ text: '/spin nvda', who: 'Rubi Promo Owner' }, ''), null); // real commands are not blocked by the name
});

test('commands: only real commands skip the checks; promo inside a command is caught', () => {
  assert.equal(classify({ text: '/x join t.me/scamchannel claim your free airdrop send your seed phrase' }, ''), 'scam');
  assert.equal(classify({ text: '/nudge list us on CoinTrending' }, ''), 'promo');
  assert.equal(classify({ text: '/nudge let me pick a monthly tenor' }, ''), null);
  assert.equal(classify({ text: '/spin tsla' }, ''), null);
});

test('normalization: NFKC, capital-I trick, zero-width, dotted words', () => {
  assert.equal(unglyph('hoIders'), 'holders');
  assert.equal(unglyph('𝖥𝖺𝗇𝖼𝗒'), 'Fancy');
  assert.equal(unglyph('a​b'), 'ab');
  assert.equal(squash('re.launching t0kens air.drop'), 'relaunching tokens airdrop');
  assert.ok(impersonates('V0lvaira_admin')); assert.ok(impersonates('VAIRA official'));
  assert.ok(impersonatesStaff('Volvaira Support')); assert.ok(!impersonatesStaff('volvaira fan'));
  assert.ok(claimsStaff('Mesh || Co-Founder ||')); assert.ok(!claimsStaff('Dev Patel'));
});

test('links: official places pass, everything else is a link offence', () => {
  for (const l of ['https://volvaira.xyz/desk', 'x.com/volvaira', 't.me/volvaira', 't.me/volvairabot', 'https://robinhoodchain.blockscout.com/tx/0x1', 'https://sourcify.dev/x']) assert.ok(officialLink(l), l);
  for (const l of ['t.me/othergroup', 'volvaira-claim.com', 'x.com/someone', `https://dexscreener.com/robinhood/0x${'2'.repeat(40)}`]) assert.ok(!officialLink(l, CA), l);
  assert.ok(officialLink(`https://dexscreener.com/robinhood/${CA}`, CA));
  assert.equal(classify({ text: 'look at t.me/othergroup' }, CA), 'link');
});

test('strikes: promo warns first, 2nd within 24 h bans; scam and impersonation ban at once', () => {
  const s = new Strikes();
  assert.equal(s.add(7, 0), 1); assert.equal(decide('promo', 1), 'warn');
  assert.equal(s.add(7, 3600_000), 2); assert.equal(decide('promo', 2), 'ban');
  assert.equal(s.add(8, 0), 1); assert.equal(s.add(8, 25 * 3600_000), 1); // old strike expired
  assert.equal(decide('link', 1), 'warn'); assert.equal(decide('forward', 2), 'ban');
  assert.equal(decide('scam', 1), 'ban'); assert.equal(decide('impersonation', 1), 'ban');
});

test('flood: the same line 3 times within 2 h', () => {
  const r = new Repeats();
  assert.equal(r.hit(1, 'join our group now', 0), 1);
  assert.equal(r.hit(1, 'Join our  group now', 1000), 2);
  assert.equal(r.hit(1, 'join our group now', 2000), 3);
  assert.equal(r.hit(2, 'gm', 0), 0);
});

test('/flag: 2 members or 1 admin', () => {
  const f = new Flags();
  assert.equal(f.add(1, 10, 100, false), false);
  assert.equal(f.add(1, 10, 100, false), false);
  assert.equal(f.add(1, 10, 101, false), true);
  assert.equal(f.add(1, 11, 200, true), true);
});

test('join: fake staff, project name and promo names are refused at the door; normal names pass', () => {
  for (const n of ['Dev', 'Dev ', 'Admin', 'Owner', 'Raid_leadd Admin', 'Volvaira Support', 'Rubi Promo Owner', 'Promo', 'Stacy | (Marketing Kols & Influencer)', '𝖣𝖾𝗏',
    'Mesh || Co-Founder ||', 'Tobias Ezra || Marketing Manager 🎉', 'AltDeck Sales 1', '𝖨𝗇𝖿𝗅𝗎𝖾𝗇𝖼𝖾 𝖬𝖺𝗋𝗄𝖾𝗍𝖾𝗋', 'Hania_CEO', 'Volvaira', 'V0LVAIRA']) assert.ok(joinBlocked(n), n);
  for (const n of ['Devon Smith', 'Karey', 'Yard$$', 'Crypto Beast', 'Dev Patel', 'Team Rocket', 'Mod Squad', 'Daniel Sales', 'Growth Hacker', 'Valeria']) assert.ok(!joinBlocked(n), n);
  assert.ok(!joinBlocked('alice', 'alice_dev')); assert.ok(joinBlocked('alice', 'volvaira_admin')); assert.ok(joinBlocked('bob', 'kol_marketing'));
});

test('join: expired checks are swept; welcome links the pinned post, Spin desk and /rules and escapes names', () => {
  const r = sweep([{ user: 1, chat: 1, prompt: 1, until: 100, name: 'a' }, { user: 2, chat: 1, prompt: 2, until: 300, name: 'b' }], 200);
  assert.deepEqual(r.expired.map((p) => p.user), [1]); assert.deepEqual(r.keep.map((p) => p.user), [2]);
  const w = welcomeHtml(5, 'Rina <b>', 42);
  assert.match(w, /t\.me\/volvaira\/42/); assert.match(w, /volvaira\.xyz\/desk/); assert.match(w, /\/rules/); assert.ok(!w.includes('<b>'));
});
