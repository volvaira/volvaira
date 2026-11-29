import { createReadTools } from './read-tools.js';
import type { ToolContext, VolvairaModule, VolvairaTool } from './types.js';
import { createWriteTools } from './write-tools.js';

export * from './constants.js';
export { vairaStakeAbi, erc20Abi } from './abi.js';
export { apiRequest, VolvairaApiError } from './http.js';
export { ArgError } from './validate.js';
export { createReadTools, RIM_RULE_LIMITS } from './read-tools.js';
export { createWriteTools, prepareStake, prepareWithdraw, prepareClaim, prepareExit, encodeApprove } from './write-tools.js';
export type { StakeOptions } from './write-tools.js';
export type * from './types.js';

/** All 11 tools: 7 reads + 4 prepare-only writes. */
export function createVolvairaTools(ctx: ToolContext = {}): VolvairaTool[] {
  return [...createReadTools(ctx), ...createWriteTools(ctx)];
}

/**
 * Module in the shape of Oak's internal `CreateModule` ((context) => { name, tools }).
 * Pass Oak's ModuleContext or any object with an optional `http` fetch.
 */
export function createVolvairaModule(ctx: ToolContext = {}): VolvairaModule {
  return { name: 'volvaira', tools: createVolvairaTools(ctx) };
}

/** Look up and run a tool by name. */
export async function runVolvairaTool(name: string, args: Record<string, unknown> = {}, opts: ToolContext & { wallet?: `0x${string}` } = {}): Promise<unknown> {
  const tool = createVolvairaTools(opts).find((t) => t.name === name);
  if (!tool) throw new Error(`Unknown Volvaira tool: ${name}`);
  return tool.execute(args, opts.wallet);
}
