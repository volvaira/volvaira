import { getAddress, isAddress, type Address } from 'viem';

export class ArgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArgError';
  }
}

export function asAddress(value: unknown, field: string): Address {
  if (typeof value !== 'string' || !isAddress(value, { strict: false })) {
    throw new ArgError(`${field} must be a 0x-prefixed 20-byte address.`);
  }
  return getAddress(value);
}

/** Positive base-unit amount as a decimal integer string (Oak convention: never floats). */
export function asBaseUnits(value: unknown, field: string): bigint {
  const s = typeof value === 'bigint' ? value.toString() : value;
  if (typeof s !== 'string' || !/^[0-9]{1,78}$/.test(s)) {
    throw new ArgError(`${field} must be a decimal base-unit string, e.g. "1000000000000000000" for 1 VAIRA (18 decimals).`);
  }
  const n = BigInt(s);
  if (n <= 0n) throw new ArgError(`${field} must be greater than zero.`);
  if (n >= 2n ** 256n) throw new ArgError(`${field} does not fit in uint256.`);
  return n;
}

export function asOptionalNumber(value: unknown, field: string, min: number, max: number, integer = false): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ArgError(`${field} must be a number.`);
  if (integer && !Number.isInteger(value)) throw new ArgError(`${field} must be an integer.`);
  if (value < min || value > max) throw new ArgError(`${field} must be between ${min} and ${max}.`);
  return value;
}

export function asString(value: unknown, field: string, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new ArgError(`${field} is not valid.`);
  return value;
}
