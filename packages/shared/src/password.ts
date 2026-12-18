import { createHash, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';

export const PASSWORD_HASH_PREFIX = 'pbkdf2';
export const PBKDF2_DIGEST = 'sha256';
export const PBKDF2_ITERATIONS = 100000;
export const PBKDF2_KEYLEN = 32;
export const PBKDF2_SALT_BYTES = 16;
const MAX_PASSWORD_LENGTH = 1024;
const SALT_HEX_LENGTH = PBKDF2_SALT_BYTES * 2;
const HASH_HEX_LENGTH = PBKDF2_KEYLEN * 2;
const LEGACY_SHA256_HEX_LENGTH = 64;

export type PasswordVerification =
  | { ok: true; format: 'pbkdf2' | 'legacy-sha256'; needsRehash: boolean }
  | { ok: false; reason: 'invalid_password' | 'invalid_hash_format' | 'unsupported_hash_format' };

function safeEqualHex(expectedHex: string, actualHex: string): boolean {
  if (expectedHex.length !== actualHex.length) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = Buffer.from(actualHex, 'hex');
  if (expected.length !== actual.length || expected.length === 0) return false;
  return timingSafeEqual(expected, actual);
}

function isHex(value: string, expectedLength: number): boolean {
  return value.length === expectedLength && /^[0-9a-f]+$/i.test(value);
}

function parsePbkdf2Hash(stored: string): { saltHex: string; hashHex: string } | null {
  const parts = stored.split(':');
  if (parts.length !== 3) return null;
  const [prefix, saltHex, hashHex] = parts;
  if (prefix !== PASSWORD_HASH_PREFIX) return null;
  if (!isHex(saltHex, SALT_HEX_LENGTH)) return null;
  if (!isHex(hashHex, HASH_HEX_LENGTH)) return null;
  return { saltHex, hashHex };
}

function isLegacySha256Format(stored: string): boolean {
  return isHex(stored, LEGACY_SHA256_HEX_LENGTH);
}

export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error('INVALID_PASSWORD_INPUT');
  }
  const salt = randomBytes(PBKDF2_SALT_BYTES).toString('hex');
  const hash = pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST).toString('hex');
  return `${PASSWORD_HASH_PREFIX}:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string, options?: { allowLegacy?: boolean }): PasswordVerification {
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, reason: 'invalid_password' };
  }
  if (typeof stored !== 'string' || stored.length === 0 || stored.length > 512) {
    return { ok: false, reason: 'invalid_hash_format' };
  }

  if (stored.startsWith(`${PASSWORD_HASH_PREFIX}:`)) {
    const parsed = parsePbkdf2Hash(stored);
    if (!parsed) {
      // Damaged/unknown modern format must never fall back to legacy.
      return { ok: false, reason: 'invalid_hash_format' };
    }
    const calc = pbkdf2Sync(password, parsed.saltHex, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST).toString('hex');
    return safeEqualHex(parsed.hashHex, calc)
      ? { ok: true, format: 'pbkdf2', needsRehash: false }
      : { ok: false, reason: 'invalid_password' };
  }

  // Legacy path only for the exact documented historical format.
  if (!isLegacySha256Format(stored)) {
    return { ok: false, reason: 'unsupported_hash_format' };
  }
  if (!options?.allowLegacy) {
    return { ok: false, reason: 'unsupported_hash_format' };
  }
  const legacy = createHash('sha256').update(`maas:${password}`).digest('hex');
  return safeEqualHex(stored.toLowerCase(), legacy)
    ? { ok: true, format: 'legacy-sha256', needsRehash: true }
    : { ok: false, reason: 'invalid_password' };
}
