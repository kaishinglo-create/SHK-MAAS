import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS ETAPPE 2: payment records (unallocated when no permissible receivable)', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-pay-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55506;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any; let prisma: any;
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    const mig = (n: string) => new URL(`../../../packages/db/prisma/migrations/${n}/migration.sql`, import.meta.url).pathname;
    for (const m of ['0001_init','0002_workflow_job_engine','0003_workflow_start_idempotency','0004_work_order_report','0005_work_order_report_review','0006_quote_drafts','0007_quote_versions','0008_invoice_drafts_payments','0009_payment_allocation_correction_ref','0010_payment_record_reversal','0011_material_ledger']) {
      run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig(m)}`);
    }
    process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public`;
    process.env.MAAS_JWT_SECRET = 'test-jwt-secret-0123456789abcdef-VALID-LOCAL';
    process.env.MAAS_DEVICE_ENROLL_SECRET = 'test-device-enroll-secret-LOCAL-01';
    process.env.MAAS_ALLOW_PUBLIC_REGISTRATION = 'false';
    process.env.MAAS_CALL_RECORDING_DEFAULT = 'false';
    process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION = 'false';
    const { buildApp, hashPassword } = await import('./app.js');
    ({ prisma } = await import('@maas/db'));
    const [adminRole, buchRole, techRole] = await Promise.all([
      prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } }),
      prisma.role.create({ data: { name: 'BUCHHALTUNG', description: 'buch' } }),
      prisma.role.create({ data: { name: 'TECHNIKER', description: 'tech' } }),
    ]);
    const pw = hashPassword('testpass123');
    await Promise.all([
      prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: pw, roleId: adminRole.id } }),
      prisma.user.create({ data: { email:'buch@maas.local', displayName:'Buch', passwordHash: pw, roleId: buchRole.id } }),
      prisma.user.create({ data: { email:'tech@maas.local', displayName:'Tech', passwordHash: pw, roleId: techRole.id } }),
    ]);
    await prisma.device.createMany({ data: [
      { name:'AdminPC', deviceType:'desktop', fingerprint:'fp-admin-0001', status:'ACTIVE' },
      { name:'BuchPC', deviceType:'desktop', fingerprint:'fp-buch-0001', status:'ACTIVE' },
      { name:'Tech', deviceType:'mobile', fingerprint:'fp-tech-0001', status:'ACTIVE' },
    ]});
    const customer = await prisma.customer.create({ data: { firstName:'Max', lastName:'Mustermann' } });
    // internal draft exists but is NOT a receivable
    const draft = await prisma.invoiceDraft.create({ data: { customerId: customer.id, status:'INTERNALLY_APPROVED', currency:'EUR', netTotalCents:1000, taxTotalCents:190, grossTotalCents:1190 } });
    app = await buildApp();
    const login = async (email:string, fp:string) => { const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: fp } }); assert.equal(r.statusCode,200); return r.json().token as string; };
    const adminT = await login('admin@maas.local','fp-admin-0001');
    const buchT = await login('buch@maas.local','fp-buch-0001');
    const techT = await login('tech@maas.local','fp-tech-0001');
    const h = (tok:string) => ({ authorization: `Bearer ${tok}` });

    await t.test('manual payment record is stored unallocated (no receivable created)', async () => {
      const res = await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: customer.id, amountCents: 5000, currency:'EUR', receivedAt:'2026-12-17T10:00:00.000Z', reference:'Ueberweisung-1', idempotencyKey:'pay-000001' } });
      assert.equal(res.statusCode,200);
      const b = res.json();
      assert.equal(b.amountCents,5000);
      assert.equal(b.customerId, customer.id);
      assert.deepEqual(b.allocations, []);
      // no receivable/dummy object created
      const draftCount = await prisma.invoiceDraft.count();
      assert.equal(draftCount, 1);
      const allocCount = await prisma.paymentAllocation.count();
      assert.equal(allocCount, 0);
    });

    await t.test('idempotent retry same payload returns same record; different payload => conflict', async () => {
      const payload = { customerId: customer.id, amountCents: 1200, currency:'EUR', receivedAt:'2026-12-17T11:00:00.000Z', reference:'R2', idempotencyKey:'pay-idem-1' };
      const r1 = await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload });
      const r2 = await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload });
      assert.equal(r1.statusCode,200); assert.equal(r2.statusCode,200);
      assert.equal(r1.json().id, r2.json().id);
      const diff = await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ ...payload, amountCents: 1300 } });
      assert.equal(diff.statusCode,409);
      assert.equal(diff.json().error,'IDEMPOTENCY_CONFLICT');
    });

    await t.test('invalid amount/currency/customer rejected; no partial record', async () => {
      const before = await prisma.paymentRecord.count();
      const badAmt = await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: customer.id, amountCents: 0, currency:'EUR', receivedAt:'2026-12-17T11:00:00.000Z', idempotencyKey:'pay-bad-1' } });
      assert.equal(badAmt.statusCode,400);
      const badCur = await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: customer.id, amountCents: 100, currency:'USD', receivedAt:'2026-12-17T11:00:00.000Z', idempotencyKey:'pay-bad-2' } });
      assert.equal(badCur.statusCode,400);
      const badCust = await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: '00000000-0000-0000-0000-000000000000', amountCents: 100, currency:'EUR', receivedAt:'2026-12-17T11:00:00.000Z', idempotencyKey:'pay-bad-3' } });
      assert.equal(badCust.statusCode,400);
      const after = await prisma.paymentRecord.count();
      assert.equal(after, before);
    });

    await t.test('allocation to invoice draft / without permissible target is rejected; payment remains unallocated', async () => {
      const rec = (await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: customer.id, amountCents: 2000, currency:'EUR', receivedAt:'2026-12-17T12:00:00.000Z', idempotencyKey:'pay-unalloc-1' } })).json();
      const toDraft = await app.inject({ method:'POST', url:`/payment-records/${rec.id}/allocations`, headers:h(buchT), payload:{ type:'ALLOCATION', amountCents: 500, invoiceDraftId: draft.id } });
      assert.equal(toDraft.statusCode,409);
      assert.equal(toDraft.json().error,'NO_PERMISSIBLE_ALLOCATION_TARGET');
      const noTarget = await app.inject({ method:'POST', url:`/payment-records/${rec.id}/allocations`, headers:h(buchT), payload:{ type:'ALLOCATION', amountCents: 500 } });
      assert.equal(noTarget.statusCode,409);
      const fresh = (await app.inject({ method:'GET', url:`/payment-records/${rec.id}`, headers:h(buchT) })).json();
      assert.deepEqual(fresh.allocations, []);
      const allocCount = await prisma.paymentAllocation.count();
      assert.equal(allocCount, 0);
    });

    await t.test('unauthorized role cannot write; read allowed for authorized', async () => {
      const r = await app.inject({ method:'POST', url:'/payment-records', headers:h(techT), payload:{ customerId: customer.id, amountCents: 100, currency:'EUR', receivedAt:'2026-12-17T12:00:00.000Z', idempotencyKey:'pay-tech-1' } });
      assert.equal(r.statusCode,403);
      const list = await app.inject({ method:'GET', url:'/payment-records', headers:h(buchT) });
      assert.equal(list.statusCode,200);
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
