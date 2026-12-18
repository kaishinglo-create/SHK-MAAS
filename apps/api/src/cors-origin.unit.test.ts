import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './app.js';

const baseEnv = {
  MAAS_JWT_SECRET: 'test-jwt-secret-0123456789abcdef-VALID-LOCAL',
  MAAS_DEVICE_ENROLL_SECRET: 'test-device-enroll-secret-LOCAL-01',
  MAAS_ALLOW_PUBLIC_REGISTRATION: 'false',
  MAAS_CALL_RECORDING_DEFAULT: 'false',
  MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION: 'false',
};

test('CORS: explicit origins only', async (t) => {
  await t.test('allows exact configured origin', async () => {
    const app = await buildApp({ env: { ...baseEnv, MAAS_CORS_ORIGIN: 'http://127.0.0.1:4173,http://127.0.0.1:4174' } });
    const res = await app.inject({ method: 'OPTIONS', url: '/health', headers: { origin: 'http://127.0.0.1:4173', 'access-control-request-method': 'GET' } });
    assert.equal(res.headers['access-control-allow-origin'], 'http://127.0.0.1:4173');
    await app.close();
  });

  await t.test('rejects foreign origin', async () => {
    const app = await buildApp({ env: { ...baseEnv, MAAS_CORS_ORIGIN: 'http://127.0.0.1:4173,http://127.0.0.1:4174' } });
    const res = await app.inject({ method: 'OPTIONS', url: '/health', headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    await app.close();
  });

  await t.test('rejects other localhost port not configured', async () => {
    const app = await buildApp({ env: { ...baseEnv, MAAS_CORS_ORIGIN: 'http://127.0.0.1:4173' } });
    const res = await app.inject({ method: 'OPTIONS', url: '/health', headers: { origin: 'http://127.0.0.1:9999', 'access-control-request-method': 'GET' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    await app.close();
  });

  await t.test('rejects origin null when not configured', async () => {
    const app = await buildApp({ env: { ...baseEnv, MAAS_CORS_ORIGIN: 'http://127.0.0.1:4173' } });
    const res = await app.inject({ method: 'OPTIONS', url: '/health', headers: { origin: 'null', 'access-control-request-method': 'GET' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    await app.close();
  });

  await t.test('default denies cross-origin when no env set', async () => {
    const app = await buildApp({ env: { ...baseEnv } });
    const res = await app.inject({ method: 'OPTIONS', url: '/health', headers: { origin: 'http://127.0.0.1:4173', 'access-control-request-method': 'GET' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    await app.close();
  });
});
