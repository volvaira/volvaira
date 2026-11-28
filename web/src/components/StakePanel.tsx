'use client';
import { useCallback, useEffect, useState } from 'react';
import { createPublicClient, createWalletClient, custom, defineChain, http, maxUint256, parseAbi, parseUnits, type Address, type EIP1193Provider } from 'viem';
import type { StakeStats } from '@/lib/types';
import { CHAIN_ID, EXPLORER, RPC_URL } from '@/lib/config';
import { eth, tokens } from '@/lib/format';

// Connect a wallet and stake / withdraw / claim on VairaStake (chain 4663). Works only when the API reports a
// deployed VairaStake; otherwise it renders an honest disabled state. The wallet signs; this page never holds keys.
const chain = defineChain({ id: CHAIN_ID, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC_URL] } }, blockExplorers: { default: { name: 'Blockscout', url: EXPLORER } } });
const STAKE = parseAbi(['function stake(uint256)', 'function withdraw(uint256)', 'function claim()', 'function exit()']);
const ERC20 = parseAbi(['function approve(address,uint256) returns (bool)']);
type Me = { staked: string; stakedRaw: string; earnedEth: string; walletBalance: string | null; walletBalanceRaw: string | null; allowanceRaw: string | null };

export function StakePanel({ stats }: { stats: StakeStats | null }) {
  const live = stats && stats.deployed ? stats : null;
  const [addr, setAddr] = useState<Address | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [amt, setAmt] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ text: string; tx?: string } | null>(null);
  const provider = () => (typeof window !== 'undefined' ? (window as unknown as { ethereum?: EIP1193Provider }).ethereum : undefined);

  const refresh = useCallback(async (a: Address) => {
    try { const r = await fetch(`/api/stake/${a}`); if (r.ok) setMe(await r.json()); } catch { /* keep last */ }
  }, []);
  useEffect(() => { if (addr) { refresh(addr); const id = setInterval(() => refresh(addr), 15_000); return () => clearInterval(id); } }, [addr, refresh]);

  if (!live) {
    return (
      <div className="frame pad">
        <div className="lc__top"><span className="label">Stake $VAIRA</span><span className="tag">Not open yet</span></div>
        <p>{stats && !stats.deployed ? stats.message : 'The API did not answer. Staking state is unknown right now.'}</p>
        <div className="btn-row"><button className="btn" type="button" disabled aria-disabled="true">Connect wallet</button><button className="btn btn--primary" type="button" disabled aria-disabled="true">Stake</button></div>
        <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>The buttons turn on when the VairaStake address is set on this site. No address is shown before it exists.</p>
      </div>
    );
  }

  const decimals = live.token.decimals;
  const connect = async () => {
    const p = provider();
    if (!p) { setMsg({ text: 'No browser wallet found. Install one that supports Robinhood Chain (chain id 4663).' }); return; }
    try {
      const w = createWalletClient({ chain, transport: custom(p) });
      const [a] = await w.requestAddresses();
      try { await w.switchChain({ id: CHAIN_ID }); } catch { await w.addChain({ chain }); }
      setAddr(a); setMsg(null);
    } catch (e) { setMsg({ text: (e as Error).message.split('\n')[0] }); }
  };

  const send = async (label: string, fn: (w: ReturnType<typeof createWalletClient>, a: Address) => Promise<`0x${string}`>) => {
    const p = provider();
    if (!p || !addr) return;
    setBusy(label); setMsg(null);
    try {
      const w = createWalletClient({ chain, transport: custom(p), account: addr });
      const pub = createPublicClient({ chain, transport: http(RPC_URL) });
      const hash = await fn(w, addr);
      setMsg({ text: `${label}: sent, waiting for the block…`, tx: hash });
      const rc = await pub.waitForTransactionReceipt({ hash });
      setMsg({ text: `${label}: ${rc.status === 'success' ? 'confirmed' : 'reverted'}`, tx: hash });
      await refresh(addr);
    } catch (e) { setMsg({ text: `${label}: ${(e as Error).message.split('\n')[0]}` }); } finally { setBusy(''); }
  };

  const units = () => { try { return amt ? parseUnits(amt, decimals) : 0n; } catch { return 0n; } };
  const stake = () => send('Stake', async (w, a) => {
    const v = units();
    if (v <= 0n) throw new Error('enter an amount');
    if (BigInt(me?.allowanceRaw ?? '0') < v) {
      const h = await w.writeContract({ address: live.token.address as Address, abi: ERC20, functionName: 'approve', args: [live.address as Address, maxUint256], account: a, chain });
      await createPublicClient({ chain, transport: http(RPC_URL) }).waitForTransactionReceipt({ hash: h });
    }
    return w.writeContract({ address: live.address as Address, abi: STAKE, functionName: 'stake', args: [v], account: a, chain });
  });
  const withdraw = () => send('Withdraw', (w, a) => { const v = units(); if (v <= 0n) throw new Error('enter an amount'); return w.writeContract({ address: live.address as Address, abi: STAKE, functionName: 'withdraw', args: [v], account: a, chain }); });
  const claim = () => send('Claim', (w, a) => w.writeContract({ address: live.address as Address, abi: STAKE, functionName: 'claim', account: a, chain }));

  return (
    <div className="frame pad">
      <div className="lc__top"><span className="label">Stake $VAIRA</span><span className={`tag ${live.stream.active ? 'tag--on' : ''}`}>{live.stream.active ? 'Streaming now' : 'No stream running'}</span></div>
      {!addr ? (
        <button className="btn btn--primary" type="button" onClick={connect}>Connect wallet</button>
      ) : (
        <>
          <dl className="kv">
            <dt>Wallet</dt><dd className="break">{addr.slice(0, 6)}…{addr.slice(-4)}</dd>
            <dt>$VAIRA in wallet</dt><dd className="live">{tokens(me?.walletBalance)}</dd>
            <dt>Staked</dt><dd className="live">{tokens(me?.staked)}</dd>
            <dt>Earned, claimable</dt><dd className="live">{eth(me?.earnedEth, 8)}</dd>
          </dl>
          <div className="field" style={{ marginTop: 16 }}>
            <label htmlFor="amt">Amount, $VAIRA</label>
            <input id="amt" inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))} />
          </div>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn btn--primary" type="button" onClick={stake} disabled={!!busy}>{busy === 'Stake' ? 'Staking…' : 'Stake'}</button>
            <button className="btn" type="button" onClick={withdraw} disabled={!!busy}>{busy === 'Withdraw' ? 'Withdrawing…' : 'Withdraw'}</button>
            <button className="btn" type="button" onClick={claim} disabled={!!busy}>{busy === 'Claim' ? 'Claiming…' : 'Claim ETH'}</button>
          </div>
        </>
      )}
      {msg && <p className="small" role="status" style={{ marginTop: 12, marginBottom: 0 }}>{msg.text}{msg.tx && <> · <a href={`${EXPLORER}/tx/${msg.tx}`} target="_blank" rel="noopener noreferrer">tx</a></>}</p>}
      <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>No lock: withdraw any time. Stake first needs one approval of $VAIRA to the VairaStake contract.</p>
    </div>
  );
}
