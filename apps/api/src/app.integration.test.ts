import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('API + PostgreSQL integration (temp DB)', { timeout: 180000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-api-pg-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55434;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any;
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    const mig = new URL('../../../packages/db/prisma/migrations/0001_init/migration.sql', import.meta.url).pathname;
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig}`);
    process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public`;
    process.env.MAAS_JWT_SECRET = 'test-secret-test-secret-test-secret-123';
    process.env.MAAS_DEVICE_ENROLL_SECRET = 'enroll-secret-test-0123456789012345';
    process.env.MAAS_ALLOW_PUBLIC_REGISTRATION = 'false';
    process.env.MAAS_CALL_RECORDING_DEFAULT = 'false';

    const { buildApp, hashPassword } = await import('./app.js');
    const { prisma } = await import('@maas/db');

    // seed minimal
    const role = await prisma.role.create({ data: { name: 'ADMIN', description: 'Admin' } });
    const bueroRole = await prisma.role.create({ data: { name: 'BUERO', description: 'Buero' } });
    await prisma.user.create({ data: { email: 'admin@maas.local', displayName: 'Admin', passwordHash: hashPassword('testpass123'), roleId: role.id } });
    await prisma.user.create({ data: { email: 'buero@maas.local', displayName: 'Buero', passwordHash: hashPassword('testpass123'), roleId: bueroRole.id } });

    app = await buildApp();

    // public register disabled
    const reg = await app.inject({ method:'POST', url:'/auth/register', payload:{} });
    assert.equal(reg.statusCode, 404);

    // enroll device
    const enroll = await app.inject({ method:'POST', url:'/auth/device/enroll', payload:{ enrollSecret:'enroll-secret-test-0123456789012345', name:'PC1', deviceType:'desktop', fingerprint:'fp-12345678' } });
    assert.equal(enroll.statusCode, 200);

    // login blocked for unknown device
    const badDevice = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'admin@maas.local', password:'testpass123', deviceFingerprint:'unknown-fp-999' } });
    assert.equal(badDevice.statusCode, 403);

    // login ok
    const login = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'admin@maas.local', password:'testpass123', deviceFingerprint:'fp-12345678' } });
    assert.equal(login.statusCode, 200);
    const token = login.json().token;
    assert.ok(token);

    // create customer
    const cust = await app.inject({ method:'POST', url:'/customers', headers:{ authorization:`Bearer ${token}` }, payload:{ firstName:'Erika', lastName:'Muster' } });
    assert.equal(cust.statusCode, 200);
    const customerId = cust.json().id;

    // list customers
    const list = await app.inject({ method:'GET', url:'/customers', headers:{ authorization:`Bearer ${token}` } });
    assert.equal(list.statusCode, 200);
    assert.equal(list.json().items.length, 1);

    // RBAC: buero cannot read audit logs
    const loginBuero = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'buero@maas.local', password:'testpass123', deviceFingerprint:'fp-12345678' } });
    const bueroToken = loginBuero.json().token;
    const auditDenied = await app.inject({ method:'GET', url:'/audit-logs', headers:{ authorization:`Bearer ${bueroToken}` } });
    assert.equal(auditDenied.statusCode, 403);

    // audit log contains mutation
    const auditOk = await app.inject({ method:'GET', url:'/audit-logs', headers:{ authorization:`Bearer ${token}` } });
    assert.equal(auditOk.statusCode, 200);
    const actions = auditOk.json().items.map((i:any)=>i.action);
    assert.ok(actions.includes('customer.created'));

    // disabled device blocked
    await prisma.device.update({ where: { fingerprint: 'fp-12345678' }, data: { status: 'REVOKED' } });
    const revoked = await app.inject({ method:'GET', url:'/customers', headers:{ authorization:`Bearer ${token}` } });
    assert.equal(revoked.statusCode, 403);

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
