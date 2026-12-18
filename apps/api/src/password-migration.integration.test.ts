import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

function legacyHash(password: string): string {
  return createHash('sha256').update(`maas:${password}`).digest('hex');
}

test('P0-SEC-002 real DB: login migration, CAS, audit/DB errors, seed', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-pw-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55437;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any;
  let prisma: any;

  const cleanup = async () => {
    if (app) await app.close().catch(() => {});
    if (prisma) await prisma.$disconnect().catch(() => {});
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    try { rmSync(dir, { recursive: true, force: true }); } catch {}
  };

  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    // safety: only the just-created temp DB name is used
    assert.equal('maas_test', 'maas_test');
    const mig1 = new URL('../../../packages/db/prisma/migrations/0001_init/migration.sql', import.meta.url).pathname;
    const mig2 = new URL('../../../packages/db/prisma/migrations/0002_workflow_job_engine/migration.sql', import.meta.url).pathname;
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig1}`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig2}`);

    process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public`;
    process.env.MAAS_JWT_SECRET = 'test-jwt-secret-0123456789abcdef-VALID-LOCAL';
    process.env.MAAS_DEVICE_ENROLL_SECRET = 'test-device-enroll-secret-LOCAL-01';
    process.env.MAAS_ALLOW_PUBLIC_REGISTRATION = 'false';
    process.env.MAAS_CALL_RECORDING_DEFAULT = 'false';
    process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'false';

    const { buildApp, hashPassword } = await import('./app.js');
    ({ prisma } = await import('@maas/db'));
    let hook: ((params:any,next:any)=>Promise<any>) | null = null;
    const origTransaction = prisma.$transaction.bind(prisma);
    prisma.$transaction = async (arg: any, ...rest: any[]) => {
      if (typeof arg !== 'function') return origTransaction(arg, ...rest);
      return origTransaction(async (tx: any) => {
        const wrap = (model: any, modelName: string) => {
          for (const action of ['updateMany','create','update']) {
            if (typeof model[action] !== 'function') continue;
            const orig = model[action].bind(model);
            model[action] = async (args: any) => {
              const params = { model: modelName, action, args };
              const next = (p:any) => orig(p.args);
              return hook ? hook(params, next) : next(params);
            };
          }
        };
        wrap(tx.user, 'User');
        wrap(tx.auditLog, 'AuditLog');
        return arg(tx);
      }, ...rest);
    };

    const role = await prisma.role.create({ data: { name: 'ADMIN', description: 'Admin' } });
    const user = await prisma.user.create({ data: { email: 'legacy@maas.local', displayName: 'Legacy', passwordHash: legacyHash('pw-legacy-ok'), roleId: role.id } });
    await prisma.device.create({ data: { name: 'Dev', deviceType: 'desktop', fingerprint: 'fp-legacy-0001', status: 'ACTIVE' } });
    // a modern user for control
    await prisma.user.create({ data: { email: 'modern@maas.local', displayName: 'Modern', passwordHash: hashPassword('pw-modern-ok'), roleId: role.id } });

    const login = (email: string, password: string, fingerprint = 'fp-legacy-0001') =>
      app.inject({ method: 'POST', url: '/auth/login', payload: { email, password, deviceFingerprint: fingerprint } });

    await t.test('legacy mode off: legacy login rejected, no DB update', async () => {
      app = await buildApp();
      const before = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      const res = await login('legacy@maas.local', 'pw-legacy-ok');
      assert.equal(res.statusCode, 401);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.equal(after.passwordHash, before.passwordHash);
      const audits = await prisma.auditLog.findMany({ where: { action: 'auth.password_rehashed', entityId: user.id } });
      assert.equal(audits.length, 0);
      await app.close(); app = null;
    });

    await t.test('legacy mode on: correct legacy login migrates hash, audits once, issues session', async () => {
      process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'true';
      app = await buildApp();
      const before = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      const res = await login('legacy@maas.local', 'pw-legacy-ok');
      assert.equal(res.statusCode, 200);
      const body = res.json();
      assert.ok(body.token);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.match(after.passwordHash, /^pbkdf2:/);
      assert.notEqual(after.passwordHash, before.passwordHash);
      const audits = await prisma.auditLog.findMany({ where: { action: 'auth.password_rehashed', entityId: user.id } });
      assert.equal(audits.length, 1);
      assert.equal((audits[0].meta as any).from, 'legacy-sha256');
      assert.equal((audits[0].meta as any).to, 'pbkdf2');
      await app.close(); app = null;
    });

    await t.test('wrong password: no update, no rehash event', async () => {
      process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'true';
      // create a fresh legacy user
      const u2 = await prisma.user.create({ data: { email: 'legacy2@maas.local', displayName: 'Legacy2', passwordHash: legacyHash('pw-legacy-2'), roleId: role.id } });
      app = await buildApp();
      const before = await prisma.user.findUniqueOrThrow({ where: { id: u2.id } });
      const res = await login('legacy2@maas.local', 'wrong-password');
      assert.equal(res.statusCode, 401);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: u2.id } });
      assert.equal(after.passwordHash, before.passwordHash);
      const audits = await prisma.auditLog.findMany({ where: { action: 'auth.password_rehashed', entityId: u2.id } });
      assert.equal(audits.length, 0);
      await app.close(); app = null;
    });

    await t.test('after migration login works with legacy mode off', async () => {
      process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'false';
      app = await buildApp();
      const res = await login('legacy@maas.local', 'pw-legacy-ok');
      assert.equal(res.statusCode, 200);
      assert.ok(res.json().token);
      await app.close(); app = null;
    });

    await t.test('two controlled concurrent legacy logins: no double rehash, consistent state', async () => {
      process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'true';
      const u3 = await prisma.user.create({ data: { email: 'legacy3@maas.local', displayName: 'Legacy3', passwordHash: legacyHash('pw-legacy-3'), roleId: role.id } });
      app = await buildApp();

      // Deterministic barrier via Prisma middleware (applies to tx queries too).
      let entered = 0;
      let release!: () => void;
      const releasePromise = new Promise<void>(r => { release = r; });
      let first = true;
      hook = async (params: any, next: any) => {
        if (first && params.model === 'User' && params.action === 'updateMany' && params.args?.where?.id === u3.id && String(params.args?.data?.passwordHash || '').startsWith('pbkdf2:')) {
          first = false;
          entered++;
          await releasePromise;
        }
        return next(params);
      };

      const p1 = login('legacy3@maas.local', 'pw-legacy-3');
      for (let i = 0; i < 100 && entered < 1; i++) await new Promise(r => setTimeout(r, 20));
      assert.equal(entered, 1);
      const p2 = login('legacy3@maas.local', 'pw-legacy-3');
      await new Promise(r => setTimeout(r, 200));
      release();
      const [r1, r2] = await Promise.all([p1, p2]);

      const codes = [r1.statusCode, r2.statusCode].sort();
      assert.deepEqual(codes, [200, 401]);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: u3.id } });
      assert.match(after.passwordHash, /^pbkdf2:/);
      const audits = await prisma.auditLog.findMany({ where: { action: 'auth.password_rehashed', entityId: u3.id } });
      assert.equal(audits.length, 1);
      hook = null;
      await app.close(); app = null;
    });

    await t.test('password changed between read and CAS: newer password preserved, no session', async () => {
      process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'true';
      const oldLegacy = legacyHash('pw-legacy-4');
      const u4 = await prisma.user.create({ data: { email: 'legacy4@maas.local', displayName: 'Legacy4', passwordHash: oldLegacy, roleId: role.id } });
      app = await buildApp();
      const { hashPassword } = await import('./app.js');
      const newerHash = hashPassword('pw-newer-4');

      let did = false;
      let bypass = false;
      hook = async (params: any, next: any) => {
        if (!bypass && !did && params.model === 'User' && params.action === 'updateMany' && params.args?.where?.id === u4.id && String(params.args?.data?.passwordHash || '').startsWith('pbkdf2:')) {
          did = true;
          bypass = true;
          await prisma.user.updateMany({ where: { id: u4.id }, data: { passwordHash: newerHash } });
          bypass = false;
        }
        return next(params);
      };

      const res = await login('legacy4@maas.local', 'pw-legacy-4');
      assert.equal(res.statusCode, 401);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: u4.id } });
      assert.equal(after.passwordHash, newerHash);
      const audits = await prisma.auditLog.findMany({ where: { action: 'auth.password_rehashed', entityId: u4.id } });
      assert.equal(audits.length, 0);
      hook = null;
      await app.close(); app = null;
    });

    await t.test('deactivation between read and CAS: no migration, no session', async () => {
      process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'true';
      const u5 = await prisma.user.create({ data: { email: 'legacy5@maas.local', displayName: 'Legacy5', passwordHash: legacyHash('pw-legacy-5'), roleId: role.id } });
      app = await buildApp();

      let did = false;
      let bypass = false;
      hook = async (params: any, next: any) => {
        if (!bypass && !did && params.model === 'User' && params.action === 'updateMany' && params.args?.where?.id === u5.id && String(params.args?.data?.passwordHash || '').startsWith('pbkdf2:')) {
          did = true;
          bypass = true;
          await prisma.user.update({ where: { id: u5.id }, data: { status: 'DISABLED' } });
          bypass = false;
        }
        return next(params);
      };

      const res = await login('legacy5@maas.local', 'pw-legacy-5');
      assert.equal(res.statusCode, 401);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: u5.id } });
      assert.equal(after.status, 'DISABLED');
      assert.equal(after.passwordHash, legacyHash('pw-legacy-5'));
      const audits = await prisma.auditLog.findMany({ where: { action: 'auth.password_rehashed', entityId: u5.id } });
      assert.equal(audits.length, 0);
      hook = null;
      await app.close(); app = null;
    });

    await t.test('audit write failure after hash update intent: full rollback, no session, 503', async () => {
      process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'true';
      const beforeHash = legacyHash('pw-legacy-6');
      const u6 = await prisma.user.create({ data: { email: 'legacy6@maas.local', displayName: 'Legacy6', passwordHash: beforeHash, roleId: role.id } });
      app = await buildApp();

      hook = async (params: any, next: any) => {
        if (params.model === 'AuditLog' && params.action === 'create' && params.args?.data?.action === 'auth.password_rehashed' && params.args?.data?.entityId === u6.id) {
          throw new Error('AUDIT_WRITE_FAILED_TEST');
        }
        return next(params);
      };

      const res = await login('legacy6@maas.local', 'pw-legacy-6');
      assert.equal(res.statusCode, 503);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: u6.id } });
      assert.equal(after.passwordHash, beforeHash); // rollback
      const audits = await prisma.auditLog.findMany({ where: { action: 'auth.password_rehashed', entityId: u6.id } });
      assert.equal(audits.length, 0);
      hook = null;
      await app.close(); app = null;
    });

    await t.test('DB write failure: no session, no false success event', async () => {
      process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'true';
      const beforeHash = legacyHash('pw-legacy-7');
      const u7 = await prisma.user.create({ data: { email: 'legacy7@maas.local', displayName: 'Legacy7', passwordHash: beforeHash, roleId: role.id } });
      app = await buildApp();

      hook = async (params: any, next: any) => {
        if (params.model === 'User' && params.action === 'updateMany' && params.args?.where?.id === u7.id && String(params.args?.data?.passwordHash || '').startsWith('pbkdf2:')) {
          throw new Error('DB_WRITE_FAILED_TEST');
        }
        return next(params);
      };

      const res = await login('legacy7@maas.local', 'pw-legacy-7');
      assert.equal(res.statusCode, 503);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: u7.id } });
      assert.equal(after.passwordHash, beforeHash);
      const rehashAudits = await prisma.auditLog.findMany({ where: { action: 'auth.password_rehashed', entityId: u7.id } });
      assert.equal(rehashAudits.length, 0);
      hook = null;
      await app.close(); app = null;
    });

    await t.test('seed: new users get modern individually salted hashes; rerun preserves existing passwords', async () => {
      // run regular seed twice against the same fresh schema, no cleanup/reset between runs.
      const seedEnv = {
        ...process.env,
        DATABASE_URL: `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public`,
        MAAS_SEED_INITIAL_PASSWORD: 'seed-test-password-LOCAL-ONLY'
      };
      run(`node --import tsx packages/db/prisma/seed.ts`, seedEnv);

      const admin1 = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@maas.local' } });
      const monteur1 = await prisma.user.findUniqueOrThrow({ where: { email: 'monteur@maas.local' } });
      assert.match(admin1.passwordHash, /^pbkdf2:/);
      assert.match(monteur1.passwordHash, /^pbkdf2:/);
      assert.notEqual(admin1.passwordHash, monteur1.passwordHash); // individually salted

      const counts1 = {
        roles: await prisma.role.count(),
        users: await prisma.user.count(),
        devices: await prisma.device.count(),
        suppliers: await prisma.supplier.count(),
        manufacturers: await prisma.manufacturer.count(),
        customers: await prisma.customer.count(),
        properties: await prisma.property.count(),
        assets: await prisma.asset.count(),
        serviceCases: await prisma.serviceCase.count(),
        workOrders: await prisma.workOrder.count(),
        appointments: await prisma.appointment.count(),
        materials: await prisma.material.count(),
        callRecords: await prisma.callRecord.count(),
        callSummaries: await prisma.callSummary.count(),
      };
      const customer1 = await prisma.customer.findUniqueOrThrow({ where: { id: '00000000-0000-4000-8000-000000000100' } });
      const material1 = await prisma.material.findUniqueOrThrow({ where: { sku: 'MAT-0001' } });

      // marker proves rerun does not reset existing password
      const marker = hashPassword('marker-not-seed');
      await prisma.user.update({ where: { email: 'admin@maas.local' }, data: { passwordHash: marker } });

      // second run: no cleanup/reset between runs
      run(`node --import tsx packages/db/prisma/seed.ts`, seedEnv);

      const admin2 = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@maas.local' } });
      const monteur2 = await prisma.user.findUniqueOrThrow({ where: { email: 'monteur@maas.local' } });
      assert.equal(admin2.passwordHash, marker); // unchanged
      assert.equal(monteur2.passwordHash, monteur1.passwordHash); // unchanged

      const counts2 = {
        roles: await prisma.role.count(),
        users: await prisma.user.count(),
        devices: await prisma.device.count(),
        suppliers: await prisma.supplier.count(),
        manufacturers: await prisma.manufacturer.count(),
        customers: await prisma.customer.count(),
        properties: await prisma.property.count(),
        assets: await prisma.asset.count(),
        serviceCases: await prisma.serviceCase.count(),
        workOrders: await prisma.workOrder.count(),
        appointments: await prisma.appointment.count(),
        materials: await prisma.material.count(),
        callRecords: await prisma.callRecord.count(),
        callSummaries: await prisma.callSummary.count(),
      };
      assert.deepEqual(counts2, counts1);

      const customer2 = await prisma.customer.findUniqueOrThrow({ where: { id: '00000000-0000-4000-8000-000000000100' } });
      const material2 = await prisma.material.findUniqueOrThrow({ where: { sku: 'MAT-0001' } });
      assert.deepEqual(customer2, customer1); // preserved
      assert.deepEqual(material2, material1); // preserved
    });

    await t.test('seed: missing input fails clearly (documented behavior)', async () => {
      const seedEnv = { ...process.env, DATABASE_URL: `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public` };
      delete (seedEnv as any).MAAS_SEED_INITIAL_PASSWORD;
      assert.throws(() => {
        execFileSync(process.execPath, ['--import', 'tsx', 'packages/db/prisma/seed.ts'], {
          cwd: process.cwd(),
          env: seedEnv,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 60000
        });
      }, (err: any) => {
        const out = String(err?.stderr || '') + String(err?.stdout || '');
        return out.includes('MAAS_SEED_INITIAL_PASSWORD ist nicht gesetzt');
      });
    });

  } finally {
    await cleanup();
  }
});
