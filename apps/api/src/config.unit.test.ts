import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApiConfig, ConfigValidationError } from './config.js';
import { buildApp } from './app.js';

const VALID_JWT = 'test-jwt-secret-0123456789abcdef-VALID-LOCAL';
const VALID_ENROLL = 'test-device-enroll-secret-LOCAL-01';

test('valid explicit config is accepted', () => {
  const cfg = loadApiConfig({
    MAAS_JWT_SECRET: VALID_JWT,
    MAAS_DEVICE_ENROLL_SECRET: VALID_ENROLL,
    MAAS_ALLOW_PUBLIC_REGISTRATION: 'false',
    MAAS_CALL_RECORDING_DEFAULT: 'false'
  } as NodeJS.ProcessEnv);
  assert.equal(cfg.jwtSecret, VALID_JWT);
  assert.equal(cfg.deviceEnrollSecret, VALID_ENROLL);
  assert.equal(cfg.allowPublicRegistration, false);
  assert.equal(cfg.callRecordingDefault, false);
});

test('missing JWT secret is rejected', () => {
  assert.throws(
    () => loadApiConfig({ MAAS_DEVICE_ENROLL_SECRET: VALID_ENROLL } as NodeJS.ProcessEnv),
    (err: unknown) => err instanceof ConfigValidationError && err.message.includes('MAAS_JWT_SECRET') && err.message.includes('nicht gesetzt')
  );
});

test('missing device enroll secret is rejected', () => {
  assert.throws(
    () => loadApiConfig({ MAAS_JWT_SECRET: VALID_JWT } as NodeJS.ProcessEnv),
    (err: unknown) => err instanceof ConfigValidationError && err.message.includes('MAAS_DEVICE_ENROLL_SECRET') && err.message.includes('nicht gesetzt')
  );
});

test('empty secrets are rejected', () => {
  assert.throws(
    () => loadApiConfig({ MAAS_JWT_SECRET: '   ', MAAS_DEVICE_ENROLL_SECRET: VALID_ENROLL } as NodeJS.ProcessEnv),
    (err: unknown) => err instanceof ConfigValidationError && err.message.includes('MAAS_JWT_SECRET') && err.message.includes('leer')
  );
  assert.throws(
    () => loadApiConfig({ MAAS_JWT_SECRET: VALID_JWT, MAAS_DEVICE_ENROLL_SECRET: '' } as NodeJS.ProcessEnv),
    (err: unknown) => err instanceof ConfigValidationError && err.message.includes('MAAS_DEVICE_ENROLL_SECRET') && err.message.includes('leer')
  );
});

test('known unsafe example/placeholder secrets are rejected', () => {
  assert.throws(
    () => loadApiConfig({ MAAS_JWT_SECRET: 'change-me-local-jwt-secret-min-32-chars', MAAS_DEVICE_ENROLL_SECRET: VALID_ENROLL } as NodeJS.ProcessEnv),
    (err: unknown) => err instanceof ConfigValidationError && err.message.includes('MAAS_JWT_SECRET') && err.message.includes('unsicheren Beispiel-/Platzhalterwert')
  );
  assert.throws(
    () => loadApiConfig({ MAAS_JWT_SECRET: VALID_JWT, MAAS_DEVICE_ENROLL_SECRET: 'change-me-device-enroll-secret' } as NodeJS.ProcessEnv),
    (err: unknown) => err instanceof ConfigValidationError && err.message.includes('MAAS_DEVICE_ENROLL_SECRET') && err.message.includes('unsicheren Beispiel-/Platzhalterwert')
  );
});

test('too-short secrets are rejected with minimum-length note (not entropy proof)', () => {
  assert.throws(
    () => loadApiConfig({ MAAS_JWT_SECRET: 'short-but-not-placeholder-value', MAAS_DEVICE_ENROLL_SECRET: VALID_ENROLL } as NodeJS.ProcessEnv),
    (err: unknown) => err instanceof ConfigValidationError && err.message.includes('zu kurz') && err.message.includes('kein Entropienachweis')
  );
});

test('invalid config prevents app startup (buildApp fails before listen)', async () => {
  await assert.rejects(
    () => buildApp({ env: { MAAS_JWT_SECRET: '', MAAS_DEVICE_ENROLL_SECRET: '' } as NodeJS.ProcessEnv }),
    (err: unknown) => err instanceof ConfigValidationError
  );
});

test('explicit valid config allows app startup path (buildApp succeeds)', async () => {
  const app = await buildApp({ env: { MAAS_JWT_SECRET: VALID_JWT, MAAS_DEVICE_ENROLL_SECRET: VALID_ENROLL } as NodeJS.ProcessEnv });
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  await app.close();
});
