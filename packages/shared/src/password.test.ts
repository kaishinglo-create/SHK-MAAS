import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { hashPassword, verifyPassword, PBKDF2_ITERATIONS, PBKDF2_KEYLEN } from './password.js';

function legacyHash(password: string): string {
  return createHash('sha256').update(`maas:${password}`).digest('hex');
}

test('modern password hash verifies successfully', () => {
  const stored = hashPassword('SynthetikPasswort-123!');
  const res = verifyPassword('SynthetikPasswort-123!', stored, { allowLegacy: false });
  assert.deepEqual(res, { ok: true, format: 'pbkdf2', needsRehash: false });
});

test('wrong modern password is rejected', () => {
  const stored = hashPassword('SynthetikPasswort-123!');
  const res = verifyPassword('falsch', stored, { allowLegacy: false });
  assert.deepEqual(res, { ok: false, reason: 'invalid_password' });
});

test('legacy login verifies and requests migration when legacy mode enabled', () => {
  const stored = legacyHash('AltPasswort-123');
  const res = verifyPassword('AltPasswort-123', stored, { allowLegacy: true });
  assert.deepEqual(res, { ok: true, format: 'legacy-sha256', needsRehash: true });
});

test('wrong legacy password is rejected and gives no migration signal', () => {
  const stored = legacyHash('AltPasswort-123');
  const res = verifyPassword('falsch', stored, { allowLegacy: true });
  assert.deepEqual(res, { ok: false, reason: 'invalid_password' });
});

test('legacy hash is rejected when legacy mode disabled', () => {
  const stored = legacyHash('AltPasswort-123');
  const res = verifyPassword('AltPasswort-123', stored, { allowLegacy: false });
  assert.deepEqual(res, { ok: false, reason: 'unsupported_hash_format' });
});

test('malformed modern hash is rejected and never falls back to legacy', () => {
  const malformed = 'pbkdf2:broken';
  const res = verifyPassword('irgendwas', malformed, { allowLegacy: true });
  assert.deepEqual(res, { ok: false, reason: 'invalid_hash_format' });
});

test('unknown hash format is rejected', () => {
  const res = verifyPassword('irgendwas', '$argon2id$v=19$m=65536,t=3,p=4$abc$def', { allowLegacy: true });
  assert.deepEqual(res, { ok: false, reason: 'unsupported_hash_format' });
});

test('manipulated pbkdf2 parameters/shape do not cause unbounded work', () => {
  // Oversized component is rejected by strict parser before KDF.
  const oversizedSalt = 'a'.repeat(5000);
  const oversizedHash = 'b'.repeat(5000);
  const bad = `pbkdf2:${oversizedSalt}:${oversizedHash}`;
  const start = Date.now();
  const res = verifyPassword('pw', bad, { allowLegacy: true });
  const elapsed = Date.now() - start;
  assert.deepEqual(res, { ok: false, reason: 'invalid_hash_format' });
  assert.ok(elapsed < 1000, `parser should reject quickly, took ${elapsed}ms`);
});

test('hashPassword emits strict pbkdf2 format', () => {
  const stored = hashPassword('NeuesPasswort-456!');
  const parts = stored.split(':');
  assert.equal(parts.length, 3);
  assert.equal(parts[0], 'pbkdf2');
  assert.equal(parts[1].length, 32); // 16 bytes hex
  assert.equal(parts[2].length, 64); // 32 bytes hex
  assert.equal(PBKDF2_ITERATIONS, 100000);
  assert.equal(PBKDF2_KEYLEN, 32);
});
