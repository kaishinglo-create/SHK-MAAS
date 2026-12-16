import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.js';

process.env.MAAS_JWT_SECRET = 'test-jwt-secret-at-least-32-characters';
process.env.MAAS_DEVICE_ENROLL_SECRET = 'test-device-enroll-secret-123456';

test('health endpoint responds ok', async () => {
  const app = await buildApp();
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().status, 'ok');
  await app.close();
});

test('public registration is disabled', async () => {
  const app = await buildApp();
  const res = await app.inject({ method: 'POST', url: '/auth/register', payload: { email: 'x@y.de' } });
  assert.equal(res.statusCode, 404);
  await app.close();
});
