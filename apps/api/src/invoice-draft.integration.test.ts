import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS ETAPPE 2: invoice drafts (internal, no issuance)', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-inv-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55496;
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
    const [adminRole, bueroRole, techRole, buchRole] = await Promise.all([
      prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } }),
      prisma.role.create({ data: { name: 'BUERO', description: 'buero' } }),
      prisma.role.create({ data: { name: 'TECHNIKER', description: 'tech' } }),
      prisma.role.create({ data: { name: 'BUCHHALTUNG', description: 'buch' } }),
    ]);
    const pw = hashPassword('testpass123');
    await Promise.all([
      prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: pw, roleId: adminRole.id } }),
      prisma.user.create({ data: { email:'buero@maas.local', displayName:'Buero', passwordHash: pw, roleId: bueroRole.id } }),
      prisma.user.create({ data: { email:'tech@maas.local', displayName:'Tech', passwordHash: pw, roleId: techRole.id } }),
      prisma.user.create({ data: { email:'buch@maas.local', displayName:'Buch', passwordHash: pw, roleId: buchRole.id } }),
    ]);
    await prisma.device.createMany({ data: [
      { name:'AdminPC', deviceType:'desktop', fingerprint:'fp-admin-0001', status:'ACTIVE' },
      { name:'BueroPC', deviceType:'desktop', fingerprint:'fp-buero-0001', status:'ACTIVE' },
      { name:'Tech', deviceType:'mobile', fingerprint:'fp-tech-0001', status:'ACTIVE' },
      { name:'BuchPC', deviceType:'desktop', fingerprint:'fp-buch-0001', status:'ACTIVE' },
    ]});
    const customer = await prisma.customer.create({ data: { firstName:'Max', lastName:'Mustermann' } });
    const customer2 = await prisma.customer.create({ data: { firstName:'Erika', lastName:'Muster' } });
    const property = await prisma.property.create({ data: { customerId: customer.id, name:'Haus', street:'S1', zip:'12345', city:'Berlin', country:'DE' } });
    const sc = await prisma.serviceCase.create({ data: { customerId: customer.id, propertyId: property.id, title:'Fall', description:'Desc' } });
    const wo = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, status: 'PLANNED' } });
    const q = await prisma.quote.create({ data: { customerId: customer.id, propertyId: property.id, serviceCaseId: sc.id, status:'DRAFT', currency:'EUR', title:'Q', netTotalCents:0, taxTotalCents:0, grossTotalCents:0, currentVersionNo:1 } });
    const qv = await prisma.quoteVersion.create({ data: { quoteId:q.id, versionNo:1, status:'INTERNALLY_APPROVED', currency:'EUR', title:'Q', customerId:customer.id, propertyId:property.id, serviceCaseId:sc.id, netTotalCents:1000, taxTotalCents:190, grossTotalCents:1190, snapshotHash:'h' } });
    app = await buildApp();
    const login = async (email:string, fp:string) => { const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: fp } }); assert.equal(r.statusCode,200); return r.json().token as string; };
    const adminT = await login('admin@maas.local','fp-admin-0001');
    const bueroT = await login('buero@maas.local','fp-buero-0001');
    const techT = await login('tech@maas.local','fp-tech-0001');
    const buchT = await login('buch@maas.local','fp-buch-0001');
    const h = (tok:string) => ({ authorization: `Bearer ${tok}` });

    await t.test('create draft: server-side calc, source refs, issue blocked, no issuance', async () => {
      const res = await app.inject({ method:'POST', url:'/invoice-drafts', headers:h(buchT), payload:{
        customerId: customer.id, propertyId: property.id, serviceCaseId: sc.id, workOrderId: wo.id, quoteVersionId: qv.id,
        title:'Entwurf', idempotencyKey:'inv-000001',
        lines:[
          { sourceType:'WORK_ORDER', sourceId: wo.id, sourceReference:'WO-1', description:'Arbeit', quantity:'1.250', unit:'Std', unitPriceCents:10000, taxRatePercent:'19.00' },
          { sourceType:'QUOTE_VERSION', sourceId: qv.id, sourceReference:'QV-1', description:'Material', quantity:'2', unit:'Stk', unitPriceCents:2599, taxRatePercent:'7.00' },
        ]
      }});
      assert.equal(res.statusCode,200);
      const b = res.json();
      assert.equal(b.status,'DRAFT');
      assert.equal(b.issuedAt, null);
      assert.match(String(b.issueBlockedReason||''), /gesperrt/i);
      // line 1: 10000*1.25=12500 net, tax 2375, gross 14875
      assert.equal(b.lines[0].lineNetCents,12500);
      assert.equal(b.lines[0].lineTaxCents,2375);
      assert.equal(b.lines[0].lineGrossCents,14875);
      assert.equal(b.lines[0].sourceType,'WORK_ORDER');
      assert.equal(b.lines[0].sourceId, wo.id);
      // line 2: 2599*2=5198 net, tax 7% => 363.86 => 364, gross 5562
      assert.equal(b.lines[1].lineNetCents,5198);
      assert.equal(b.lines[1].lineTaxCents,364);
      assert.equal(b.lines[1].lineGrossCents,5562);
      assert.equal(b.netTotalCents,17698);
      assert.equal(b.taxTotalCents,2739);
      assert.equal(b.grossTotalCents,20437);
      // no issuance endpoint
      const issueTry = await app.inject({ method:'POST', url:`/invoice-drafts/${b.id}/issue`, headers:h(adminT), payload:{} });
      assert.equal(issueTry.statusCode,404);
    });

    await t.test('idempotent create retry returns same draft', async () => {
      const payload = { customerId: customer.id, title:'Idem', idempotencyKey:'inv-idem-1', lines:[{sourceType:'MANUAL',description:'X',quantity:'1',unit:'Stk',unitPriceCents:100,taxRatePercent:'19.00'}] };
      const r1 = await app.inject({ method:'POST', url:'/invoice-drafts', headers:h(buchT), payload });
      const r2 = await app.inject({ method:'POST', url:'/invoice-drafts', headers:h(buchT), payload });
      assert.equal(r1.statusCode,200); assert.equal(r2.statusCode,200);
      assert.equal(r1.json().id, r2.json().id);
      const count = await prisma.invoiceDraft.count({ where: { idempotencyKey:'inv-idem-1' } });
      assert.equal(count,1);
    });

    await t.test('invalid ref / relationship mismatch rejected', async () => {
      const bad = await app.inject({ method:'POST', url:'/invoice-drafts', headers:h(buchT), payload:{ customerId: customer2.id, workOrderId: wo.id, idempotencyKey:'inv-bad-1', lines:[{sourceType:'MANUAL',description:'X',quantity:'1',unit:'Stk',unitPriceCents:100,taxRatePercent:'19.00'}] } });
      assert.equal(bad.statusCode,400);
      assert.equal(bad.json().error,'RELATIONSHIP_MISMATCH');
      const badSource = await app.inject({ method:'POST', url:'/invoice-drafts', headers:h(buchT), payload:{ customerId: customer.id, idempotencyKey:'inv-bad-2', lines:[{sourceType:'WORK_ORDER', sourceId: '00000000-0000-0000-0000-000000000000', description:'X',quantity:'1',unit:'Stk',unitPriceCents:100,taxRatePercent:'19.00'}] } });
      assert.equal(badSource.statusCode,400);
    });

    await t.test('unauthorized role cannot write/approve; buero can read', async () => {
      const rRead = await app.inject({ method:'GET', url:'/invoice-drafts', headers:h(bueroT) });
      assert.equal(rRead.statusCode,200);
      const r = await app.inject({ method:'POST', url:'/invoice-drafts', headers:h(techT), payload:{ customerId: customer.id, idempotencyKey:'inv-tech-1', lines:[] } });
      assert.equal(r.statusCode,403);
    });

    await t.test('update requires expectedUpdatedAt + conflict on stale version; internal approval path', async () => {
      const created = (await app.inject({ method:'POST', url:'/invoice-drafts', headers:h(buchT), payload:{ customerId: customer.id, title:'Up', idempotencyKey:'inv-up-1', lines:[{sourceType:'MANUAL',description:'A',quantity:'1',unit:'Stk',unitPriceCents:100,taxRatePercent:'19.00'}] } })).json();
      const missing = await app.inject({ method:'PUT', url:`/invoice-drafts/${created.id}`, headers:h(buchT), payload:{ customerId: customer.id, title:'x', lines:[] } });
      assert.equal(missing.statusCode,400);
      const upd = await app.inject({ method:'PUT', url:`/invoice-drafts/${created.id}`, headers:h(buchT), payload:{ customerId: customer.id, title:'Up2', expectedUpdatedAt: created.updatedAt, lines:[{sourceType:'MANUAL',description:'B',quantity:'2',unit:'Stk',unitPriceCents:100,taxRatePercent:'19.00'}] } });
      assert.equal(upd.statusCode,200);
      assert.equal(upd.json().grossTotalCents,238);
      const stale = await app.inject({ method:'PUT', url:`/invoice-drafts/${created.id}`, headers:h(buchT), payload:{ customerId: customer.id, title:'Up3', expectedUpdatedAt: created.updatedAt, lines:[{sourceType:'MANUAL',description:'C',quantity:'1',unit:'Stk',unitPriceCents:100,taxRatePercent:'19.00'}] } });
      assert.equal(stale.statusCode,409);
      // internal approval (admin has invoices:approve)
      const approved = await app.inject({ method:'POST', url:`/invoice-drafts/${created.id}/approve-internal`, headers:h(adminT), payload:{ expectedUpdatedAt: upd.json().updatedAt } });
      assert.equal(approved.statusCode,200);
      assert.equal(approved.json().status,'INTERNALLY_APPROVED');
      assert.equal(approved.json().issuedAt, null);
      // cannot edit after approval
      const editAfter = await app.inject({ method:'PUT', url:`/invoice-drafts/${created.id}`, headers:h(buchT), payload:{ customerId: customer.id, title:'X', expectedUpdatedAt: approved.json().updatedAt, lines:[] } });
      assert.equal(editAfter.statusCode,409);
    });

    await t.test('rollback on invalid line keeps no partial draft', async () => {
      const before = await prisma.invoiceDraft.count();
      const bad = await app.inject({ method:'POST', url:'/invoice-drafts', headers:h(buchT), payload:{ customerId: customer.id, idempotencyKey:'inv-rollback-1', lines:[{sourceType:'MANUAL',description:'ok',quantity:'1',unit:'Stk',unitPriceCents:100,taxRatePercent:'19.00'},{sourceType:'MANUAL',description:'bad',quantity:'-1',unit:'Stk',unitPriceCents:100,taxRatePercent:'19.00'}] } });
      assert.equal(bad.statusCode,400);
      const after = await prisma.invoiceDraft.count();
      assert.equal(after, before);
      const byKey = await prisma.invoiceDraft.findUnique({ where: { idempotencyKey:'inv-rollback-1' } });
      assert.equal(byKey, null);
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
