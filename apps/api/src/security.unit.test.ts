import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.js';

test('protected endpoint rejects missing auth', async () => {
  const app = await buildApp();
  const res = await app.inject({ method: 'GET', url: '/customers' });
  assert.equal(res.statusCode, 401);
  await app.close();
});

test('invalid token is rejected', async () => {
  const app = await buildApp();
  const res = await app.inject({ method: 'GET', url: '/customers', headers: { authorization: 'Bearer invalid' } });
  assert.equal(res.statusCode, 401);
  await app.close();
});
