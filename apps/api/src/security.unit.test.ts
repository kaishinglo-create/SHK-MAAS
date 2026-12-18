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

test('protected endpoint rejects missing auth', async () => {
  const app = await buildApp({ config: TEST_CONFIG });
  const res = await app.inject({ method: 'GET', url: '/customers' });
  assert.equal(res.statusCode, 401);
  await app.close();
});

test('invalid token is rejected', async () => {
  const app = await buildApp({ config: TEST_CONFIG });
  const res = await app.inject({ method: 'GET', url: '/customers', headers: { authorization: 'Bearer invalid' } });
  assert.equal(res.statusCode, 401);
  await app.close();
});
