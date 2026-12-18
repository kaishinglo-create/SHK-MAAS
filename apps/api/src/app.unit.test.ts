import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.js';

const TEST_CONFIG = {
  jwtSecret: 'test-jwt-secret-0123456789abcdef-VALID-LOCAL',
  deviceEnrollSecret: 'test-device-enroll-secret-LOCAL-01',
  allowPublicRegistration: false,
  callRecordingDefault: false,
  allowLegacyPasswordMigration: false
};

test('health endpoint responds ok', async () => {
  const app = await buildApp({ config: TEST_CONFIG });
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().status, 'ok');
  await app.close();
});

test('public registration is disabled', async () => {
  const app = await buildApp({ config: TEST_CONFIG });
  const res = await app.inject({ method: 'POST', url: '/auth/register', payload: { email: 'x@y.de' } });
  assert.equal(res.statusCode, 404);
  await app.close();
});
