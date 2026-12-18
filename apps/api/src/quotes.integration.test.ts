import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS QUOTE-DRAFT-001: quote drafts calc/auth/integrity (isolated PG)', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-quote-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55476;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any; let prisma: any;
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_upgrade`);
    const mig = (n: string) => new URL(`../../../packages/db/prisma/migrations/${n}/migration.sql`, import.meta.url).pathname;
    const migrations = ['0001_init','0002_workflow_job_engine','0003_workflow_start_idempotency','0004_work_order_report','0005_work_order_report_review','0006_quote_drafts','0007_quote_versions'];
    for (const m of migrations) run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig(m)}`);

    // upgrade check 0001..0005 -> 0006
    for (const m of migrations.slice(0,-1)) run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${mig(m)}`);
    writeFileSync(join(dir,'seed.sql'), `INSERT INTO "Role"(id,name,description,"createdAt") VALUES ('r1','ADMIN','a',now());
INSERT INTO "User"(id,email,"displayName","passwordHash",status,"roleId","createdAt","updatedAt") VALUES ('u1','u@x.test','U','h','ACTIVE','r1',now(),now());
INSERT INTO "Customer"(id,"firstName","lastName","createdAt","updatedAt") VALUES ('c1','A','B',now(),now());`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${join(dir,'seed.sql')}`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${mig('0006_quote_drafts')}`);
    writeFileSync(join(dir,'check.sql'), `SELECT count(*) FROM "Customer" WHERE id='c1';`);
    assert.equal(run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -t -A -f ${join(dir,'check.sql')}`).trim(), '1');

    process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public`;
    process.env.MAAS_JWT_SECRET = 'test-jwt-secret-0123456789abcdef-VALID-LOCAL';
    process.env.MAAS_DEVICE_ENROLL_SECRET = 'test-device-enroll-secret-LOCAL-01';
    process.env.MAAS_ALLOW_PUBLIC_REGISTRATION = 'false';
    process.env.MAAS_CALL_RECORDING_DEFAULT = 'false';
    process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'false';

    const { buildApp, hashPassword } = await import('./app.js');
    ({ prisma } = await import('@maas/db'));

    const [adminRole, bueroRole, monteurRole] = await Promise.all([
      prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } }),
      prisma.role.create({ data: { name: 'BUERO', description: 'buero' } }),
      prisma.role.create({ data: { name: 'MONTEUR', description: 'monteur' } }),
    ]);
    const pw = hashPassword('testpass123');
    const [admin, buero, monteur] = await Promise.all([
      prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: pw, roleId: adminRole.id } }),
      prisma.user.create({ data: { email:'buero@maas.local', displayName:'Buero', passwordHash: pw, roleId: bueroRole.id } }),
      prisma.user.create({ data: { email:'m1@maas.local', displayName:'Monteur 1', passwordHash: pw, roleId: monteurRole.id } }),
    ]);
    await prisma.device.createMany({ data: [
      { name:'AdminPC', deviceType:'desktop', fingerprint:'fp-admin-0001', status:'ACTIVE' },
      { name:'BueroPC', deviceType:'desktop', fingerprint:'fp-buero-0001', status:'ACTIVE' },
      { name:'M1', deviceType:'mobile', fingerprint:'fp-m1-000001', status:'ACTIVE' },
    ]});
    const customer = await prisma.customer.create({ data: { firstName:'Max', lastName:'Mustermann' } });
    const customer2 = await prisma.customer.create({ data: { firstName:'Erika', lastName:'Muster' } });
    const property = await prisma.property.create({ data: { customerId: customer.id, name:'Haus', street:'S1', zip:'12345', city:'Berlin', country:'DE' } });
    const sc = await prisma.serviceCase.create({ data: { customerId: customer.id, propertyId: property.id, title:'Fall', description:'Desc' } });
    const material = await prisma.material.create({ data: { sku:'MAT-1', name:'Rohr', unit:'Stk', salePriceCents: 1299 } });

    app = await buildApp();
    const login = async (email:string, fp:string) => { const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: fp } }); assert.equal(r.statusCode, 200); return r.json().token as string; };
    const adminT = await login('admin@maas.local','fp-admin-0001');
    const bueroT = await login('buero@maas.local','fp-buero-0001');
    const monteurT = await login('m1@maas.local','fp-m1-000001');
    const h = (t:string) => ({ authorization: `Bearer ${t}` });

    await t.test('exact calculation, rounding, different tax rates, fractional quantities; server ignores client totals', async () => {
      const body = {
        customerId: customer.id,
        propertyId: property.id,
        serviceCaseId: sc.id,
        title: 'Testangebot',
        idempotencyKey: 'quote-calc-1',
        // client tries to smuggle totals (ignored)
        netTotalCents: 1, taxTotalCents: 1, grossTotalCents: 1,
        lines: [
          { type:'LABOR', description:'Arbeitszeit', quantity:'1.5', unit:'Std', unitPriceCents: 10000, taxRatePercent:'19.00' }, // net 15000, tax 2850, gross 17850
          { type:'MATERIAL', description:'Material', quantity:'3', unit:'Stk', unitPriceCents: 333, taxRatePercent:'7.00', materialId: material.id }, // net 999, tax 69.93 => 70 cents? roundHalfUp(999*700/10000)=roundHalfUp(699300/10000)=roundHalfUp(69.93)=70
          { type:'FREETEXT', description:'Pauschale', quantity:'1.000', unit:'psch', unitPriceCents: 99, taxRatePercent:'19.00' }, // net 99, tax 18.81 => 19
        ]
      };
      const res = await app.inject({ method:'POST', url:'/quotes', headers:h(bueroT), payload: body });
      assert.equal(res.statusCode, 200);
      const q = res.json();
      assert.equal(q.currency, 'EUR');
      assert.equal(q.status, 'DRAFT');
      assert.equal(q.lines[0].lineNetCents, 15000);
      assert.equal(q.lines[0].lineTaxCents, 2850);
      assert.equal(q.lines[0].lineGrossCents, 17850);
      assert.equal(q.lines[1].lineNetCents, 999);
      assert.equal(q.lines[1].lineTaxCents, 70); // round half up
      assert.equal(q.lines[1].lineGrossCents, 1069);
      assert.equal(q.lines[2].lineNetCents, 99);
      assert.equal(q.lines[2].lineTaxCents, 19); // round half up
      assert.equal(q.lines[2].lineGrossCents, 118);
      assert.equal(q.netTotalCents, 16098);
      assert.equal(q.taxTotalCents, 2939);
      assert.equal(q.grossTotalCents, 19037);
      // breakdown by rate
      const b19 = q.taxBreakdown.find((x:any)=>x.taxRatePercent==='19.00');
      const b7 = q.taxBreakdown.find((x:any)=>x.taxRatePercent==='7.00');
      assert.equal(b19.netCents, 15099); assert.equal(b19.taxCents, 2869);
      assert.equal(b7.netCents, 999); assert.equal(b7.taxCents, 70);
    });

    await t.test('invalid values / inconsistent relations / unauthorized', async () => {
      const base = { customerId: customer.id, title:'x', lines:[{type:'LABOR',description:'x',quantity:'1',unit:'Std',unitPriceCents:100,taxRatePercent:'19.00'}] };
      // manipulated/invalid
      assert.equal((await app.inject({ method:'POST', url:'/quotes', headers:h(adminT), payload:{...base, lines:[{...base.lines[0], quantity:'-1'}]} })).statusCode, 400);
      assert.equal((await app.inject({ method:'POST', url:'/quotes', headers:h(adminT), payload:{...base, lines:[{...base.lines[0], unitPriceCents:-1}]} })).statusCode, 400);
      assert.equal((await app.inject({ method:'POST', url:'/quotes', headers:h(adminT), payload:{...base, lines:[{...base.lines[0], taxRatePercent:'19.999'}]} })).statusCode, 400);
      assert.equal((await app.inject({ method:'POST', url:'/quotes', headers:h(adminT), payload:{...base, lines:[{...base.lines[0], quantity:'Infinity'}]} })).statusCode, 400);
      // inconsistent relation
      const prop2 = await prisma.property.create({ data: { customerId: customer2.id, name:'Other', street:'S', zip:'1', city:'C', country:'DE' } });
      assert.equal((await app.inject({ method:'POST', url:'/quotes', headers:h(adminT), payload:{...base, propertyId: prop2.id} })).statusCode, 400);
      // monteur no access
      assert.equal((await app.inject({ method:'GET', url:'/quotes', headers:h(monteurT) })).statusCode, 403);
      assert.equal((await app.inject({ method:'POST', url:'/quotes', headers:h(monteurT), payload: base })).statusCode, 403);
    });

    await t.test('retry without duplicates; concurrent edit conflict; transaction error no half draft', async () => {
      const payload = { customerId: customer.id, title:'Dup', idempotencyKey:'quote-dup-1', lines:[{type:'LABOR',description:'A',quantity:'1',unit:'Std',unitPriceCents:1000,taxRatePercent:'19.00'}] };
      const [r1,r2] = await Promise.all([
        app.inject({ method:'POST', url:'/quotes', headers:h(bueroT), payload }),
        app.inject({ method:'POST', url:'/quotes', headers:h(bueroT), payload }),
      ]);
      assert.equal(r1.statusCode, 200); assert.equal(r2.statusCode, 200);
      assert.equal(r1.json().id, r2.json().id);
      const count = await prisma.quote.count({ where: { idempotencyKey: 'quote-dup-1' } });
      assert.equal(count, 1);

      // concurrent edit conflict
      const q = r1.json();
      const p1 = { ...payload, idempotencyKey: undefined, expectedUpdatedAt: q.updatedAt, title:'V1' };
      const p2 = { ...payload, idempotencyKey: undefined, expectedUpdatedAt: q.updatedAt, title:'V2' };
      const [u1,u2] = await Promise.all([
        app.inject({ method:'PUT', url:`/quotes/${q.id}`, headers:h(bueroT), payload: p1 }),
        app.inject({ method:'PUT', url:`/quotes/${q.id}`, headers:h(adminT), payload: p2 }),
      ]);
      assert.deepEqual([u1.statusCode,u2.statusCode].sort(), [200,409]);

      // tx error => no half draft
      const originalTx = prisma.$transaction.bind(prisma);
      let failOnce = true;
      prisma.$transaction = async (arg: any, ...rest: any[]) => {
        if (typeof arg === 'function') {
          return originalTx(async (tx: any) => {
            const wrapped = Object.create(tx);
            wrapped.auditLog = Object.create(tx.auditLog);
            wrapped.auditLog.create = async (...args: any[]) => { if (failOnce) { failOnce=false; throw new Error('INJECTED'); } return tx.auditLog.create(...args); };
            return arg(wrapped);
          }, ...rest);
        }
        return originalTx(arg, ...rest);
      };
      const before = await prisma.quote.count();
      try {
        const res = await app.inject({ method:'POST', url:'/quotes', headers:h(bueroT), payload: { customerId: customer.id, title:'boom', idempotencyKey:'quote-boom', lines:[{type:'LABOR',description:'A',quantity:'1',unit:'Std',unitPriceCents:1000,taxRatePercent:'19.00'}] } });
        assert.equal(res.statusCode, 500);
      } finally { prisma.$transaction = originalTx; }
      const after = await prisma.quote.count();
      assert.equal(after, before);
      const boom = await prisma.quote.findUnique({ where: { idempotencyKey: 'quote-boom' } });
      assert.equal(boom, null);
    });

    await t.test('article change does not change saved draft values', async () => {
      const mat = await prisma.material.create({ data: { sku:'MAT-2', name:'Ventil', unit:'Stk', salePriceCents: 500 } });
      const created = await app.inject({ method:'POST', url:'/quotes', headers:h(bueroT), payload: { customerId: customer.id, title:'Mat', idempotencyKey:'quote-mat-1', lines:[{type:'MATERIAL',description:'Ventil alt',quantity:'2',unit:'Stk',unitPriceCents:500,taxRatePercent:'19.00', materialId: mat.id}] } });
      assert.equal(created.statusCode, 200);
      assert.equal(created.json().lines[0].unitPriceCents, 500);
      // change material
      await prisma.material.update({ where: { id: mat.id }, data: { salePriceCents: 9999, name:'Ventil NEU' } });
      const reloaded = await app.inject({ method:'GET', url:`/quotes/${created.json().id}`, headers:h(bueroT) });
      assert.equal(reloaded.statusCode, 200);
      assert.equal(reloaded.json().lines[0].description, 'Ventil alt');
      assert.equal(reloaded.json().lines[0].unitPriceCents, 500);
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
