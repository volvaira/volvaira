import type { Address, Hex } from 'viem';

/** Decimal integer string, e.g. "1000000000000000000" for 1 VAIRA (18 decimals). */
export type DecimalString = string;

/**
 * Unsigned transaction, same shape as Oak's `UnsignedTx`
 * ({ to, data, value, chainId, description }). The caller's own wallet signs it.
 */
export interface UnsignedTx {
  to: Address;
  data: Hex;
  value: DecimalString;
  chainId: number;
  description: string;
}

export interface PreparedAction {
  kind: 'prepared';
  /** Nothing has been signed or sent. */
  signed: false;
  action: 'stake' | 'withdraw' | 'claim' | 'exit';
  chainId: number;
  /** Sign and send in this order. */
  transactions: UnsignedTx[];
  /** Plain-language summary to show the person before asking for a yes. */
  summary: string;
  /** True when an ERC-20 approve step is part of `transactions`. */
  approvalRequired: boolean;
  /** Human-readable steps, one per transaction. */
  steps: string[];
  warnings: string[];
  notice: string;
}

export interface ToolContext {
  /** fetch implementation (defaults to globalThis.fetch). Oak's ModuleContext provides `http`. */
  http?: typeof fetch;
  /** Volvaira API origin, default https://volvaira.xyz */
  apiBase?: string;
  /** Request timeout in ms, default 20000. */
  timeoutMs?: number;
}

export interface VolvairaTool {
  name: string;
  description: string;
  /** JSON Schema (draft-07) for the arguments object. */
  inputSchema: Record<string, unknown>;
  /** true for tools that never prepare a transaction. */
  readOnly: boolean;
  /**
   * Same call shape as Oak's ToolDefinition.execute(args, wallet).
   * `wallet` is the person's own address, used only to read allowance, stake and rewards.
   */
  execute(args: Record<string, unknown>, wallet?: Address): Promise<unknown>;
}

export interface VolvairaModule {
  name: 'volvaira';
  tools: VolvairaTool[];
}
