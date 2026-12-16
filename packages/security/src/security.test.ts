import test from 'node:test';
import assert from 'node:assert/strict';
import { signSession, verifySession, assertPermission } from './index.js';

test('session token roundtrip', async () => {
  const token = await signSession({ sub: 'u1', role: 'ADMIN', deviceId: 'd1', email: 'a@maas.local' }, 'secret-secret-secret-secret-1234');
  const claims = await verifySession(token, 'secret-secret-secret-secret-1234');
  assert.equal(claims.sub, 'u1');
  assert.equal(claims.role, 'ADMIN');
});

test('assertPermission throws for missing permission', () => {
  assert.throws(() => assertPermission('MONTEUR', 'devices:manage' as any));
});
