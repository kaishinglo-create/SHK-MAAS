import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS ETAPPE 1: quote version approve/decision/transfer', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-qv-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55486;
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
    const [adminRole, bueroRole] = await Promise.all([
      prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } }),
      prisma.role.create({ data: { name: 'BUERO', description: 'buero' } }),
    ]);
    const pw = hashPassword('testpass123');
    await Promise.all([
      prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: pw, roleId: adminRole.id } }),
      prisma.user.create({ data: { email:'buero@maas.local', displayName:'Buero', passwordHash: pw, roleId: bueroRole.id } }),
    ]);
    await prisma.device.createMany({ data: [
      { name:'AdminPC', deviceType:'desktop', fingerprint:'fp-admin-0001', status:'ACTIVE' },
      { name:'BueroPC', deviceType:'desktop', fingerprint:'fp-buero-0001', status:'ACTIVE' },
    ]});
    const customer = await prisma.customer.create({ data: { firstName:'Max', lastName:'Mustermann' } });
    const property = await prisma.property.create({ data: { customerId: customer.id, name:'Haus', street:'S1', zip:'12345', city:'Berlin', country:'DE' } });
    const sc = await prisma.serviceCase.create({ data: { customerId: customer.id, propertyId: property.id, title:'Fall', description:'Desc' } });
    app = await buildApp();
    const login = async (email:string) => { const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: email==='admin@maas.local'?'fp-admin-0001':'fp-buero-0001' } }); assert.equal(r.statusCode,200); return r.json().token as string; };
    const adminT = await login('admin@maas.local');
    const bueroT = await login('buero@maas.local');
    const h = (t:string) => ({ authorization: `Bearer ${t}` });

    const quoteRes = await app.inject({ method:'POST', url:'/quotes', headers:h(bueroT), payload:{ customerId:customer.id, propertyId:property.id, serviceCaseId:sc.id, title:'Angebot A', idempotencyKey:'qv-000001', lines:[{type:'LABOR',description:'Arbeit',quantity:'1.000',unit:'Std',unitPriceCents:10000,taxRatePercent:'19.00'}] } });
    assert.equal(quoteRes.statusCode,200);
    const quote = quoteRes.json();

    await t.test('freeze approved version, decision documented, transfer creates one WO (idempotent)', async () => {
      const approve = await app.inject({ method:'POST', url:`/quotes/${quote.id}/approve`, headers:h(bueroT), payload:{ expectedUpdatedAt: quote.updatedAt } });
      assert.equal(approve.statusCode,200);
      const v1 = approve.json();
      assert.equal(v1.status,'INTERNALLY_APPROVED');
      assert.equal(v1.versionNo,1);
      assert.equal(v1.grossTotalCents,11900);

      const decision = await app.inject({ method:'POST', url:`/quotes/${quote.id}/versions/${v1.id}/decision`, headers:h(bueroT), payload:{ decision:'ACCEPTED_DOCUMENTED', decisionDate:'2026-12-17T00:00:00.000Z', decisionReference:'Mail-2026-001', decisionNote:'Kunde hat telefonisch bestätigt, schriftlich per Mail', expectedVersionStatus:'INTERNALLY_APPROVED' } });
      assert.equal(decision.statusCode,200);
      assert.equal(decision.json().status,'ACCEPTED_DOCUMENTED');
      assert.equal(decision.json().decisionReference,'Mail-2026-001');

      const t1 = await app.inject({ method:'POST', url:`/quotes/${quote.id}/versions/${v1.id}/transfer`, headers:h(adminT), payload:{ idempotencyKey:'transfer-1', expectedVersionStatus:'ACCEPTED_DOCUMENTED' } });
      const t2 = await app.inject({ method:'POST', url:`/quotes/${quote.id}/versions/${v1.id}/transfer`, headers:h(adminT), payload:{ idempotencyKey:'transfer-1', expectedVersionStatus:'ACCEPTED_DOCUMENTED' } });
      assert.equal(t1.statusCode,200); assert.equal(t2.statusCode,200);
      assert.equal(t1.json().workOrder.id, t2.json().workOrder.id);
      const wos = await prisma.workOrder.findMany({ where: { serviceCaseId: sc.id } });
      assert.equal(wos.length,1);
    });

    await t.test('edit after approval creates new version (no overwrite)', async () => {
      // edit draft
      const q = await prisma.quote.findUnique({ where: { id: quote.id } });
      const edited = await app.inject({ method:'PUT', url:`/quotes/${quote.id}`, headers:h(bueroT), payload:{ customerId:customer.id, propertyId:property.id, serviceCaseId:sc.id, title:'Angebot A v2', notes:null, expectedUpdatedAt: q!.updatedAt.toISOString(), lines:[{type:'LABOR',description:'Arbeit neu',quantity:'2.000',unit:'Std',unitPriceCents:10000,taxRatePercent:'19.00'}] } });
      assert.equal(edited.statusCode,200);
      const approved2 = await app.inject({ method:'POST', url:`/quotes/${quote.id}/approve`, headers:h(bueroT), payload:{ expectedUpdatedAt: edited.json().updatedAt } });
      assert.equal(approved2.statusCode,200);
      assert.equal(approved2.json().versionNo,2);
      const versions = (await app.inject({ method:'GET', url:`/quotes/${quote.id}/versions`, headers:h(bueroT) })).json().items;
      assert.equal(versions.length,2);
      const v1 = versions.find((v:any)=>v.versionNo===1);
      const v2 = versions.find((v:any)=>v.versionNo===2);
      assert.equal(v1.lines[0].description,'Arbeit');
      assert.equal(v2.lines[0].description,'Arbeit neu');
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
