import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS FIELD-REVIEW-002: office review + correction revisions (isolated PG)', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-review-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55466;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any;
  let prisma: any;
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_upgrade`);
    const mig = (n: string) => new URL(`../../../packages/db/prisma/migrations/${n}/migration.sql`, import.meta.url).pathname;
    const migrations = ['0001_init','0002_workflow_job_engine','0003_workflow_start_idempotency','0004_work_order_report','0005_work_order_report_review'];
    for (const m of migrations) run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig(m)}`);

    // Upgrade test with existing submitted report (must be preserved)
    for (const m of ['0001_init','0002_workflow_job_engine','0003_workflow_start_idempotency','0004_work_order_report']) {
      run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${mig(m)}`);
    }
    const seedSql = `INSERT INTO "Role"(id,name,description,"createdAt") VALUES ('r1','ADMIN','a',now());
INSERT INTO "User"(id,email,"displayName","passwordHash",status,"roleId","createdAt","updatedAt") VALUES ('u1','u@x.test','U','h','ACTIVE','r1',now(),now());
INSERT INTO "Customer"(id,"firstName","lastName","createdAt","updatedAt") VALUES ('c1','A','B',now(),now());
INSERT INTO "ServiceCase"(id,"customerId",title,description,priority,source,status,"createdAt","updatedAt") VALUES ('sc1','c1','t','d','NORMAL','MANUAL','OPEN',now(),now());
INSERT INTO "WorkOrder"(id,"serviceCaseId",status,"createdAt","updatedAt") VALUES ('wo1','sc1','DONE',now(),now());
INSERT INTO "WorkOrderReport"(id,"workOrderId",status,"workDone","openIssues","submittedAt","submittedByUserId","createdAt","updatedAt") VALUES ('rep1','wo1','SUBMITTED','Alt','Offen',now(),'u1',now(),now());`;
    writeFileSync(join(dir,'seed.sql'), seedSql);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${join(dir,'seed.sql')}`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${mig('0005_work_order_report_review')}`);
    writeFileSync(join(dir,'check.sql'), `SELECT status::text || '|' || "reviewStatus"::text || '|' || "workDone" FROM "WorkOrderReport" WHERE id='rep1';`);
    const preserved = run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -t -A -f ${join(dir,'check.sql')}`).trim();
    assert.equal(preserved, 'SUBMITTED|PENDING_OFFICE_REVIEW|Alt');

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
    const [admin, buero, m1, m2] = await Promise.all([
      prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: pw, roleId: adminRole.id } }),
      prisma.user.create({ data: { email:'buero@maas.local', displayName:'Buero', passwordHash: pw, roleId: bueroRole.id } }),
      prisma.user.create({ data: { email:'m1@maas.local', displayName:'Monteur 1', passwordHash: pw, roleId: monteurRole.id } }),
      prisma.user.create({ data: { email:'m2@maas.local', displayName:'Monteur 2', passwordHash: pw, roleId: monteurRole.id } }),
    ]);
    await prisma.device.createMany({ data: [
      { name:'AdminPC', deviceType:'desktop', fingerprint:'fp-admin-0001', status:'ACTIVE' },
      { name:'BueroPC', deviceType:'desktop', fingerprint:'fp-buero-0001', status:'ACTIVE' },
      { name:'M1', deviceType:'mobile', fingerprint:'fp-m1-000001', status:'ACTIVE' },
      { name:'M2', deviceType:'mobile', fingerprint:'fp-m2-000001', status:'ACTIVE' },
    ]});
    const customer = await prisma.customer.create({ data: { firstName:'Max', lastName:'Mustermann' } });
    const property = await prisma.property.create({ data: { customerId: customer.id, name:'Haus', street:'S1', zip:'12345', city:'Berlin', country:'DE' } });
    const asset = await prisma.asset.create({ data: { propertyId: property.id, type:'Heizung' } });
    const sc = await prisma.serviceCase.create({ data: { customerId: customer.id, propertyId: property.id, assetId: asset.id, title:'Fall', description:'Desc' } });
    const wo = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'WO', status:'PLANNED', assignedUserId: m1.id } });

    app = await buildApp();
    const login = async (email:string, fp:string) => {
      const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: fp } });
      assert.equal(r.statusCode, 200);
      return r.json().token as string;
    };
    const adminT = await login('admin@maas.local','fp-admin-0001');
    const bueroT = await login('buero@maas.local','fp-buero-0001');
    const m1T = await login('m1@maas.local','fp-m1-000001');
    const m2T = await login('m2@maas.local','fp-m2-000001');
    const h = (t:string) => ({ authorization: `Bearer ${t}` });

    await t.test('submit -> office requests correction (reason required) -> monteur sees reason and resubmits new revision; previous revision preserved', async () => {
      // start + draft + submit (rev 1)
      const wo1 = (await app.inject({ method:'GET', url:`/work-orders/${wo.id}`, headers:h(m1T) })).json();
      assert.equal((await app.inject({ method:'POST', url:`/work-orders/${wo.id}/start`, headers:h(m1T), payload:{ expectedUpdatedAt: wo1.updatedAt } })).statusCode, 200);
      const draft = await app.inject({ method:'PUT', url:`/work-orders/${wo.id}/report/draft`, headers:h(m1T), payload:{ workDone:'Rev1 Arbeit', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:00:00.000Z', durationMinutes:60, openIssues:'Dichtung fehlt' } });
      assert.equal(draft.statusCode, 200);
      const sub1 = await app.inject({ method:'POST', url:`/work-orders/${wo.id}/report/submit`, headers:h(m1T), payload:{ workDone:'Rev1 Arbeit', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:00:00.000Z', durationMinutes:60, openIssues:'Dichtung fehlt', expectedUpdatedAt: draft.json().updatedAt } });
      assert.equal(sub1.statusCode, 200);
      assert.equal(sub1.json().reviewStatus, 'PENDING_OFFICE_REVIEW');
      assert.equal(sub1.json().currentRevisionNo, 1);

      // correction request requires reason
      const noReason = await app.inject({ method:'POST', url:`/work-orders/${wo.id}/report/review`, headers:h(bueroT), payload:{ decision:'CORRECTION_REQUESTED', expectedUpdatedAt: sub1.json().updatedAt, expectedRevisionNo: 1 } });
      assert.equal(noReason.statusCode, 400);

      // request correction
      const corr = await app.inject({ method:'POST', url:`/work-orders/${wo.id}/report/review`, headers:h(bueroT), payload:{ decision:'CORRECTION_REQUESTED', reason:'Bitte Material angeben', expectedUpdatedAt: sub1.json().updatedAt, expectedRevisionNo: 1 } });
      assert.equal(corr.statusCode, 200);
      assert.equal(corr.json().reviewStatus, 'CORRECTION_REQUESTED');

      // monteur sees reason
      const detail = (await app.inject({ method:'GET', url:`/work-orders/${wo.id}`, headers:h(m1T) })).json();
      assert.equal(detail.report.reviewStatus, 'CORRECTION_REQUESTED');
      assert.equal(detail.report.reviewReason, 'Bitte Material angeben');
      assert.equal(detail.report.revisions[0].revisionNo, 1);
      assert.equal(detail.report.revisions[0].workDone, 'Rev1 Arbeit'); // preserved

      // save corrected draft + resubmit => rev 2
      const draft2 = await app.inject({ method:'PUT', url:`/work-orders/${wo.id}/report/draft`, headers:h(m1T), payload:{ workDone:'Rev2 Arbeit mit Material', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:30:00.000Z', durationMinutes:90, openIssues:'Dichtung fehlt', expectedUpdatedAt: detail.report.updatedAt } });
      assert.equal(draft2.statusCode, 200);
      const sub2 = await app.inject({ method:'POST', url:`/work-orders/${wo.id}/report/submit`, headers:h(m1T), payload:{ workDone:'Rev2 Arbeit mit Material', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:30:00.000Z', durationMinutes:90, openIssues:'Dichtung fehlt', expectedUpdatedAt: draft2.json().updatedAt } });
      assert.equal(sub2.statusCode, 200);
      assert.equal(sub2.json().currentRevisionNo, 2);
      assert.equal(sub2.json().reviewStatus, 'PENDING_OFFICE_REVIEW');

      // previous revision unchanged
      const revs = await prisma.workOrderReportRevision.findMany({ where: { workOrderId: wo.id }, orderBy: { revisionNo: 'asc' } });
      assert.equal(revs.length, 2);
      assert.equal(revs[0].revisionNo, 1);
      assert.equal(revs[0].workDone, 'Rev1 Arbeit');
      assert.equal(revs[0].reviewStatus, 'CORRECTION_REQUESTED');
      assert.equal(revs[0].reviewReason, 'Bitte Material angeben');
      assert.equal(revs[1].revisionNo, 2);
      assert.equal(revs[1].workDone, 'Rev2 Arbeit mit Material');
      assert.equal(revs[1].reviewStatus, 'PENDING_OFFICE_REVIEW');
    });

    await t.test('office internal review; invalid transitions blocked; no customer acceptance', async () => {
      // create separate WO
      const wo2 = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'WO2', status:'IN_PROGRESS', assignedUserId: m1.id } });
      const d = await app.inject({ method:'PUT', url:`/work-orders/${wo2.id}/report/draft`, headers:h(m1T), payload:{ workDone:'Done', openIssues:'' } });
      const s = await app.inject({ method:'POST', url:`/work-orders/${wo2.id}/report/submit`, headers:h(m1T), payload:{ workDone:'Done', openIssues:'', expectedUpdatedAt: d.json().updatedAt } });
      assert.equal(s.statusCode, 200);

      // invalid: cannot review non-pending (after review)
      const ok = await app.inject({ method:'POST', url:`/work-orders/${wo2.id}/report/review`, headers:h(bueroT), payload:{ decision:'INTERNALLY_REVIEWED', expectedUpdatedAt: s.json().updatedAt, expectedRevisionNo: 1 } });
      assert.equal(ok.statusCode, 200);
      assert.equal(ok.json().reviewStatus, 'INTERNALLY_REVIEWED');

      const again = await app.inject({ method:'POST', url:`/work-orders/${wo2.id}/report/review`, headers:h(bueroT), payload:{ decision:'CORRECTION_REQUESTED', reason:'x', expectedUpdatedAt: ok.json().updatedAt, expectedRevisionNo: 1 } });
      assert.equal(again.statusCode, 409);

      // WO status DONE is technical feedback, service case not acceptance-closed
      const caseRow = await prisma.serviceCase.findUnique({ where: { id: sc.id } });
      assert.notEqual(caseRow?.status, 'DONE');
    });

    await t.test('parallel review decisions: only one wins', async () => {
      const wo3 = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'WO3', status:'IN_PROGRESS', assignedUserId: m1.id } });
      const d = await app.inject({ method:'PUT', url:`/work-orders/${wo3.id}/report/draft`, headers:h(m1T), payload:{ workDone:'P', openIssues:'x' } });
      const s = await app.inject({ method:'POST', url:`/work-orders/${wo3.id}/report/submit`, headers:h(m1T), payload:{ workDone:'P', openIssues:'x', expectedUpdatedAt: d.json().updatedAt } });
      const payloadA = { decision:'INTERNALLY_REVIEWED', expectedUpdatedAt: s.json().updatedAt, expectedRevisionNo: 1 };
      const payloadB = { decision:'CORRECTION_REQUESTED', reason:'Grund', expectedUpdatedAt: s.json().updatedAt, expectedRevisionNo: 1 };
      const [r1, r2] = await Promise.all([
        app.inject({ method:'POST', url:`/work-orders/${wo3.id}/report/review`, headers:h(bueroT), payload: payloadA }),
        app.inject({ method:'POST', url:`/work-orders/${wo3.id}/report/review`, headers:h(adminT), payload: payloadB }),
      ]);
      const codes = [r1.statusCode, r2.statusCode].sort();
      assert.deepEqual(codes, [200, 409]);
      const final = await prisma.workOrderReport.findUnique({ where: { workOrderId: wo3.id } });
      assert.ok(['INTERNALLY_REVIEWED','CORRECTION_REQUESTED'].includes(final!.reviewStatus));
    });

    await t.test('double submit idempotent; foreign monteur cannot access revisions', async () => {
      const wo4 = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'WO4', status:'IN_PROGRESS', assignedUserId: m1.id } });
      const d = await app.inject({ method:'PUT', url:`/work-orders/${wo4.id}/report/draft`, headers:h(m1T), payload:{ workDone:'D', openIssues:'' } });
      const payload = { workDone:'D', openIssues:'', expectedUpdatedAt: d.json().updatedAt };
      const [a,b] = await Promise.all([
        app.inject({ method:'POST', url:`/work-orders/${wo4.id}/report/submit`, headers:h(m1T), payload }),
        app.inject({ method:'POST', url:`/work-orders/${wo4.id}/report/submit`, headers:h(m1T), payload }),
      ]);
      assert.ok([200,409].includes(a.statusCode));
      assert.ok([200,409].includes(b.statusCode));
      assert.ok(a.statusCode===200 || b.statusCode===200);
      const revs = await prisma.workOrderReportRevision.findMany({ where: { workOrderId: wo4.id } });
      assert.equal(revs.length, 1);

      // foreign monteur cannot read
      const foreign = await app.inject({ method:'GET', url:`/work-orders/${wo4.id}`, headers:h(m2T) });
      assert.equal(foreign.statusCode, 404);
    });

    await t.test('reassignment vs concurrent mutation: old assignee cannot mutate after reassignment', async () => {
      const wo5 = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'WO5', status:'IN_PROGRESS', assignedUserId: m1.id } });
      // m1 saves draft
      const d = await app.inject({ method:'PUT', url:`/work-orders/${wo5.id}/report/draft`, headers:h(m1T), payload:{ workDone:'before', openIssues:'' } });
      assert.equal(d.statusCode, 200);
      // office reassigns to m2
      const woCur = await prisma.workOrder.findUnique({ where: { id: wo5.id } });
      const reass = await app.inject({ method:'PATCH', url:`/work-orders/${wo5.id}`, headers:h(bueroT), payload:{ assignedUserId: m2.id, expectedUpdatedAt: woCur!.updatedAt.toISOString() } });
      assert.equal(reass.statusCode, 200);
      // old assignee cannot mutate
      const staleDraft = await app.inject({ method:'PUT', url:`/work-orders/${wo5.id}/report/draft`, headers:h(m1T), payload:{ workDone:'after-reassign', openIssues:'', expectedUpdatedAt: d.json().updatedAt } });
      assert.equal(staleDraft.statusCode, 404);
      const staleSubmit = await app.inject({ method:'POST', url:`/work-orders/${wo5.id}/report/submit`, headers:h(m1T), payload:{ workDone:'after-reassign', openIssues:'', expectedUpdatedAt: d.json().updatedAt } });
      assert.equal(staleSubmit.statusCode, 404);
      // new assignee can
      const d2 = await app.inject({ method:'PUT', url:`/work-orders/${wo5.id}/report/draft`, headers:h(m2T), payload:{ workDone:'m2 draft', openIssues:'', expectedUpdatedAt: d.json().updatedAt } });
      assert.equal(d2.statusCode, 200);
    });

    await t.test('transaction error => no partial state', async () => {
      const wo6 = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'WO6', status:'IN_PROGRESS', assignedUserId: m1.id } });
      const d = await app.inject({ method:'PUT', url:`/work-orders/${wo6.id}/report/draft`, headers:h(m1T), payload:{ workDone:'X', openIssues:'' } });
      const v = d.json().updatedAt;
      const originalTx = prisma.$transaction.bind(prisma);
      let failOnce = true;
      prisma.$transaction = async (arg: any, ...rest: any[]) => {
        if (typeof arg === 'function') {
          return originalTx(async (tx: any) => {
            const wrapped = Object.create(tx);
            wrapped.auditLog = Object.create(tx.auditLog);
            wrapped.auditLog.create = async (...args: any[]) => {
              if (failOnce) { failOnce = false; throw new Error('INJECTED_AUDIT_FAILURE'); }
              return tx.auditLog.create(...args);
            };
            return arg(wrapped);
          }, ...rest);
        }
        return originalTx(arg, ...rest);
      };
      try {
        const res = await app.inject({ method:'POST', url:`/work-orders/${wo6.id}/report/submit`, headers:h(m1T), payload:{ workDone:'X2', openIssues:'', expectedUpdatedAt: v } });
        assert.equal(res.statusCode, 500);
      } finally {
        prisma.$transaction = originalTx;
      }
      const woAfter = await prisma.workOrder.findUnique({ where: { id: wo6.id }, include: { report: { include: { revisions: true } } } });
      assert.equal(woAfter?.status, 'IN_PROGRESS');
      assert.equal(woAfter?.report?.status, 'DRAFT');
      assert.equal(woAfter?.report?.revisions.length, 0); // no submitted revision created
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
