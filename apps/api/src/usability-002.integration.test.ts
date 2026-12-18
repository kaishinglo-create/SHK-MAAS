import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS USABILITY-002 closure: pagination/search + service-case status/version contract', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-us2-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55446;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any;
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    const mig1 = new URL('../../../packages/db/prisma/migrations/0001_init/migration.sql', import.meta.url).pathname;
    const mig2 = new URL('../../../packages/db/prisma/migrations/0002_workflow_job_engine/migration.sql', import.meta.url).pathname;
    const mig3 = new URL('../../../packages/db/prisma/migrations/0003_workflow_start_idempotency/migration.sql', import.meta.url).pathname;
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig1}`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig2}`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig3}`);

    process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public`;
    process.env.MAAS_JWT_SECRET = 'test-jwt-secret-0123456789abcdef-VALID-LOCAL';
    process.env.MAAS_DEVICE_ENROLL_SECRET = 'test-device-enroll-secret-LOCAL-01';
    process.env.MAAS_ALLOW_PUBLIC_REGISTRATION = 'false';
    process.env.MAAS_CALL_RECORDING_DEFAULT = 'false';
    process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'false';

    const { buildApp, hashPassword } = await import('./app.js');
    const { prisma } = await import('@maas/db');

    const roleAdmin = await prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } });
    await prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: hashPassword('testpass123'), roleId: roleAdmin.id } });
    await prisma.device.create({ data: { name:'PC', deviceType:'desktop', fingerprint:'fp-us2-0001', status:'ACTIVE' } });
    app = await buildApp();
    const login = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'admin@maas.local', password:'testpass123', deviceFingerprint:'fp-us2-0001' } });
    assert.equal(login.statusCode, 200);
    const token = login.json().token;
    const h = { authorization: `Bearer ${token}` };

    await t.test('>100 customers/properties/assets; pagination + selection outside first 100 + parent filter', async () => {
      // create 105 customers
      const customerIds: string[] = [];
      for (let i=1;i<=105;i++) {
        const r = await app.inject({ method:'POST', url:'/customers', headers:h, payload:{ firstName:`F${String(i).padStart(3,'0')}`, lastName:`L${String(i).padStart(3,'0')}` } });
        assert.equal(r.statusCode, 200);
        customerIds.push(r.json().id);
      }
      const p1 = await app.inject({ method:'GET', url:'/customers?page=1&pageSize=20', headers:h });
      const p6 = await app.inject({ method:'GET', url:'/customers?page=6&pageSize=20', headers:h }); // 101-105
      assert.equal(p1.json().items.length, 20);
      assert.equal(p6.json().items.length, 5);
      assert.equal(p6.json().total, 105);
      const outsideFirst100 = p6.json().items[0];
      // selection outside current search results / outside first page: fetch by id
      const byId = await app.inject({ method:'GET', url:`/customers/${outsideFirst100.id}`, headers:h });
      assert.equal(byId.statusCode, 200);
      assert.equal(byId.json().id, outsideFirst100.id);

      // properties/assets across pages with parent filter
      const targetCustomer = outsideFirst100.id;
      const propIds: string[] = [];
      for (let i=1;i<=25;i++) {
        const pr = await app.inject({ method:'POST', url:'/properties', headers:h, payload:{ customerId: targetCustomer, name:`Obj ${String(i).padStart(2,'0')}`, address:{street:'S',zip:'12345',city:'C',country:'DE'} } });
        assert.equal(pr.statusCode, 200);
        propIds.push(pr.json().id);
      }
      // also property for another customer
      await app.inject({ method:'POST', url:'/properties', headers:h, payload:{ customerId: customerIds[0], name:'Other', address:{street:'S',zip:'12345',city:'C',country:'DE'} } });

      const propsP1 = await app.inject({ method:'GET', url:`/properties?customerId=${targetCustomer}&page=1&pageSize=10`, headers:h });
      const propsP3 = await app.inject({ method:'GET', url:`/properties?customerId=${targetCustomer}&page=3&pageSize=10`, headers:h });
      assert.equal(propsP1.json().items.length, 10);
      assert.equal(propsP3.json().items.length, 5);
      assert.ok(propsP1.json().items.every((x:any)=>x.customerId===targetCustomer));
      assert.ok(propsP3.json().items.every((x:any)=>x.customerId===targetCustomer));

      const targetProp = propsP3.json().items[0].id;
      for (let i=1;i<=12;i++) {
        const ar = await app.inject({ method:'POST', url:'/assets', headers:h, payload:{ propertyId: targetProp, type:`T${String(i).padStart(2,'0')}` } });
        assert.equal(ar.statusCode, 200);
      }
      const assetsP1 = await app.inject({ method:'GET', url:`/assets?propertyId=${targetProp}&page=1&pageSize=10`, headers:h });
      const assetsP2 = await app.inject({ method:'GET', url:`/assets?propertyId=${targetProp}&page=2&pageSize=10`, headers:h });
      assert.equal(assetsP1.json().total, 12);
      assert.equal(assetsP2.json().items.length, 2);
      assert.ok(assetsP2.json().items.every((x:any)=>x.propertyId===targetProp));

      // selected value outside current search results (search excludes it, but id fetch works)
      const searchTerm = outsideFirst100.firstName; // e.g. F00x
      const search = await app.inject({ method:'GET', url:`/customers?q=${encodeURIComponent(searchTerm)}&page=1&pageSize=20`, headers:h });
      assert.ok(search.json().items.some((x:any)=>x.id===targetCustomer));
      const searchMiss = await app.inject({ method:'GET', url:`/customers?q=DOESNOTEXIST&page=1&pageSize=20`, headers:h });
      assert.equal(searchMiss.json().items.length, 0);
      const stillFetchable = await app.inject({ method:'GET', url:`/customers/${targetCustomer}`, headers:h });
      assert.equal(stillFetchable.statusCode, 200);
    });

    await t.test('service case status transitions + active workflow block + stale version no data loss', async () => {
      const c = await app.inject({ method:'POST', url:'/customers', headers:h, payload:{ firstName:'A', lastName:'B' } });
      const sc = await app.inject({ method:'POST', url:'/service-cases', headers:h, payload:{ customerId: c.json().id, title:'T', description:'D', priority:'NORMAL', source:'PHONE' } });
      assert.equal(sc.statusCode, 200);
      const id = sc.json().id;
      const v1 = sc.json().updatedAt;

      // allowed: OPEN -> IN_PROGRESS
      const toIp = await app.inject({ method:'PATCH', url:`/service-cases/${id}`, headers:h, payload:{ status:'IN_PROGRESS', expectedUpdatedAt: v1 } });
      assert.equal(toIp.statusCode, 200);
      assert.equal(toIp.json().status, 'IN_PROGRESS');

      // stale version (lost update protection)
      const stale = await app.inject({ method:'PATCH', url:`/service-cases/${id}`, headers:h, payload:{ title:'STALE', expectedUpdatedAt: v1 } });
      assert.equal(stale.statusCode, 409);
      const afterStale = await app.inject({ method:'GET', url:`/service-cases?q=T&page=1&pageSize=20`, headers:h });
      const current = afterStale.json().items.find((x:any)=>x.id===id);
      assert.equal(current.title, 'T'); // no data loss / no overwrite

      // allowed: IN_PROGRESS -> OPEN
      const back = await app.inject({ method:'PATCH', url:`/service-cases/${id}`, headers:h, payload:{ status:'OPEN', expectedUpdatedAt: toIp.json().updatedAt } });
      assert.equal(back.statusCode, 200);

      // blocked: DONE via generic PATCH
      const done = await app.inject({ method:'PATCH', url:`/service-cases/${id}`, headers:h, payload:{ status:'DONE', expectedUpdatedAt: back.json().updatedAt } });
      assert.equal(done.statusCode, 409);

      // active workflow blocks status change
      const start = await app.inject({ method:'POST', url:`/workflows/service-case/${id}/start`, headers:h, payload:{ idempotencyKey: 'us2-wf-1' } });
      assert.equal(start.statusCode, 200);
      const fresh = (await app.inject({ method:'GET', url:`/service-cases?q=T&page=1&pageSize=20`, headers:h })).json().items.find((x:any)=>x.id===id);
      const blocked = await app.inject({ method:'PATCH', url:`/service-cases/${id}`, headers:h, payload:{ status:'CANCELLED', expectedUpdatedAt: fresh.updatedAt } });
      assert.equal(blocked.statusCode, 409);
      const blockedBody = blocked.json();
      assert.ok(['STATUS_TRANSITION_BLOCKED_BY_WORKFLOW','STATUS_TRANSITION_NOT_ALLOWED'].includes(blockedBody.error) || String(blockedBody.message||'').includes('Workflow'));
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
