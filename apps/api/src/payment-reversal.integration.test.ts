import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS ETAPPE 2: payment record reversal (unallocated only)', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-payrev-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55516;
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
    app = await buildApp();
    const login = async (email:string, fp:string) => { const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: fp } }); assert.equal(r.statusCode,200); return r.json().token as string; };
    const adminT = await login('admin@maas.local','fp-admin-0001');
    const buchT = await login('buch@maas.local','fp-buch-0001');
    const techT = await login('tech@maas.local','fp-tech-0001');
    const h = (tok:string) => ({ authorization: `Bearer ${tok}` });

    await t.test('full reversal creates immutable counter-entry; original unchanged; effective balance 0', async () => {
      const rec = (await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: customer.id, amountCents: 5000, currency:'EUR', receivedAt:'2026-12-17T10:00:00.000Z', reference:'R-REV-1', idempotencyKey:'pay-rev-1' } })).json();
      const revRes = await app.inject({ method:'POST', url:`/payment-records/${rec.id}/reverse`, headers:h(buchT), payload:{ reason:'Fehlerhafte Erfassung', idempotencyKey:'rev-000001' } });
      assert.equal(revRes.statusCode,200);
      const rev = revRes.json();
      assert.equal(rev.kind,'REVERSAL');
      assert.equal(rev.correctsPaymentRecordId, rec.id);
      assert.equal(rev.amountCents, -5000);
      assert.equal(rev.currency,'EUR');
      assert.equal(rev.customerId, customer.id);
      assert.equal(rev.correctionReason,'Fehlerhafte Erfassung');

      const original = await prisma.paymentRecord.findUnique({ where: { id: rec.id } });
      assert.equal(original?.amountCents, 5000); // unchanged
      assert.equal(original?.kind, 'ORIGINAL');
      assert.equal(original?.customerId, customer.id);

      const all = await prisma.paymentRecord.findMany({ where: { OR: [{ id: rec.id }, { correctsPaymentRecordId: rec.id }] } });
      const sum = all.reduce((a:number,r:any)=>a + r.amountCents, 0);
      assert.equal(sum, 0); // effective balance
      assert.equal(all.length, 2);
    });

    await t.test('idempotent retry returns same reversal; same key different input => conflict', async () => {
      const rec = (await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: customer.id, amountCents: 1200, currency:'EUR', receivedAt:'2026-12-17T10:00:00.000Z', idempotencyKey:'pay-rev-2' } })).json();
      const r1 = await app.inject({ method:'POST', url:`/payment-records/${rec.id}/reverse`, headers:h(buchT), payload:{ reason:'Grund A', idempotencyKey:'rev-000002' } });
      const r2 = await app.inject({ method:'POST', url:`/payment-records/${rec.id}/reverse`, headers:h(buchT), payload:{ reason:'Grund A', idempotencyKey:'rev-000002' } });
      assert.equal(r1.statusCode,200); assert.equal(r2.statusCode,200);
      assert.equal(r1.json().id, r2.json().id);
      const diff = await app.inject({ method:'POST', url:`/payment-records/${rec.id}/reverse`, headers:h(buchT), payload:{ reason:'Grund B', idempotencyKey:'rev-000002' } });
      assert.equal(diff.statusCode,409);
    });

    await t.test('double/parallel reversal rejected; only one reversal row exists', async () => {
      const rec = (await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: customer.id, amountCents: 3000, currency:'EUR', receivedAt:'2026-12-17T10:00:00.000Z', idempotencyKey:'pay-rev-3' } })).json();
      const [a,b] = await Promise.all([
        app.inject({ method:'POST', url:`/payment-records/${rec.id}/reverse`, headers:h(buchT), payload:{ reason:'Doppelt', idempotencyKey:'rev-00003a' } }),
        app.inject({ method:'POST', url:`/payment-records/${rec.id}/reverse`, headers:h(buchT), payload:{ reason:'Doppelt', idempotencyKey:'rev-00003b' } }),
      ]);
      const codes = [a.statusCode,b.statusCode].sort();
      assert.deepEqual(codes, [200,409]);
      const revs = await prisma.paymentRecord.findMany({ where: { correctsPaymentRecordId: rec.id } });
      assert.equal(revs.length, 1);
      const original = await prisma.paymentRecord.findUnique({ where: { id: rec.id } });
      assert.equal(original?.amountCents, 3000);
    });

    await t.test('unauthorized and invalid references rejected without partial state', async () => {
      const rec = (await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: customer.id, amountCents: 700, currency:'EUR', receivedAt:'2026-12-17T10:00:00.000Z', idempotencyKey:'pay-rev-4' } })).json();
      const unauth = await app.inject({ method:'POST', url:`/payment-records/${rec.id}/reverse`, headers:h(techT), payload:{ reason:'Grund', idempotencyKey:'rev-00004u' } });
      assert.equal(unauth.statusCode,403);
      const missing = await app.inject({ method:'POST', url:`/payment-records/00000000-0000-0000-0000-000000000000/reverse`, headers:h(buchT), payload:{ reason:'Fehlt', idempotencyKey:'rev-00004m' } });
      assert.equal(missing.statusCode,404);
      const noReason = await app.inject({ method:'POST', url:`/payment-records/${rec.id}/reverse`, headers:h(buchT), payload:{ reason:'', idempotencyKey:'rev-00004n' } });
      assert.equal(noReason.statusCode,400);
      const revs = await prisma.paymentRecord.findMany({ where: { correctsPaymentRecordId: rec.id } });
      assert.equal(revs.length, 0);
      const original = await prisma.paymentRecord.findUnique({ where: { id: rec.id } });
      assert.equal(original?.amountCents, 700);
    });

    await t.test('cannot reverse a reversal entry', async () => {
      const rec = (await app.inject({ method:'POST', url:'/payment-records', headers:h(buchT), payload:{ customerId: customer.id, amountCents: 900, currency:'EUR', receivedAt:'2026-12-17T10:00:00.000Z', idempotencyKey:'pay-rev-5' } })).json();
      const rev = (await app.inject({ method:'POST', url:`/payment-records/${rec.id}/reverse`, headers:h(buchT), payload:{ reason:'Fehleingabe', idempotencyKey:'rev-000005' } })).json();
      const rev2 = await app.inject({ method:'POST', url:`/payment-records/${rev.id}/reverse`, headers:h(buchT), payload:{ reason:'Nochmal', idempotencyKey:'rev-00005b' } });
      assert.equal(rev2.statusCode,409);
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
