// Hourly keeper: calls VairaFeeSplitter.harvest() when enough creator fees are waiting.
// 10% of each harvest goes to VairaStake, 90% to the owner wallet (fixed in the contract).
// Needs viem installed next to this file (`npm i viem` in keeper/). Env: KEEPER_KEY_FILE = path to a file holding the
// keeper's gas-wallet private key (any wallet can call harvest()). Run hourly from cron or a systemd timer.
import { createPublicClient, createWalletClient, http, parseAbi, defineChain } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { readFileSync } from 'node:fs';

const chain = defineChain({ id: 4663, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: ['https://robinhood-rpc.publicnode.com'] } } });
const SPLITTER = '0x2015175285c88281A2434F36F5d1756c9aF8ac8a';
const CURVE = '0x6b7a01a0715d92f3633075a93e6c5d8050970d46';
const MIN = 10n ** 14n; // 0.0001 ETH: keeps the 10% share above VairaStake's 1e13 minimum
const abi = parseAbi(['function pending() view returns (uint256)', 'function harvest()', 'function creatorTaxBalance() view returns (uint256)']);

const pub = createPublicClient({ chain, transport: http() });
const key = readFileSync(process.env.KEEPER_KEY_FILE, 'utf8').trim();
const account = privateKeyToAccount(key.startsWith('0x') ? key : '0x' + key);
const wallet = createWalletClient({ chain, transport: http(), account });

const pending = await pub.readContract({ address: SPLITTER, abi, functionName: 'pending' });
let onCurve = 0n;
try { onCurve = await pub.readContract({ address: CURVE, abi, functionName: 'creatorTaxBalance' }); } catch {}
const total = pending + onCurve;
const gasBal = await pub.getBalance({ address: account.address });
console.log(new Date().toISOString(), `waiting ${total} wei (splitter ${pending}, curve ${onCurve}); keeper gas ${gasBal} wei`);
if (total < MIN) { console.log('below threshold, skip'); process.exit(0); }
const { request } = await pub.simulateContract({ address: SPLITTER, abi, functionName: 'harvest', account });
const hash = await wallet.writeContract(request);
const rc = await pub.waitForTransactionReceipt({ hash });
console.log('harvest', hash, rc.status);
