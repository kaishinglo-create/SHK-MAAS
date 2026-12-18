import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS FIELD-FLOW-001: monteur assignment/report flow (isolated PG)', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-field-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55456;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any;
  let prisma: any;
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_upgrade`);
    const mig = (n: string) => new URL(`../../../packages/db/prisma/migrations/${n}/migration.sql`, import.meta.url).pathname;
    // Fresh install: all migrations in order on empty DB.
    for (const m of ['0001_init','0002_workflow_job_engine','0003_workflow_start_idempotency','0004_work_order_report','0005_work_order_report_review']) {
      run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig(m)}`);
    }
    // Upgrade check: 0001-0003 existing DB, then 0004 additive, then 0005 additive.
    for (const m of ['0001_init','0002_workflow_job_engine','0003_workflow_start_idempotency']) {
      run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${mig(m)}`);
    }
    // Simulate existing data before upgrade
    const seedSql = `INSERT INTO "Role"(id,name,description,"createdAt") VALUES ('r1','ADMIN','a',now());
INSERT INTO "User"(id,email,"displayName","passwordHash",status,"roleId","createdAt","updatedAt") VALUES ('u1','u@x.test','U','h','ACTIVE','r1',now(),now());
INSERT INTO "Customer"(id,"firstName","lastName","createdAt","updatedAt") VALUES ('c1','A','B',now(),now());
INSERT INTO "ServiceCase"(id,"customerId",title,description,priority,source,status,"createdAt","updatedAt") VALUES ('sc1','c1','t','d','NORMAL','MANUAL','OPEN',now(),now());
INSERT INTO "WorkOrder"(id,"serviceCaseId",status,"createdAt","updatedAt") VALUES ('wo1','sc1','PLANNED',now(),now());`;
    const seedFile = join(dir, 'seed.sql');
    writeFileSync(seedFile, seedSql);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${seedFile}`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${mig('0004_work_order_report')}`);
    // Existing submitted report before 0005 upgrade (must be preserved)
    const pre5 = `INSERT INTO "WorkOrderReport"(id,"workOrderId",status,"workDone","openIssues","submittedAt","submittedByUserId","createdAt","updatedAt") VALUES ('rep1','wo1','SUBMITTED','Altarbeit','Offen',now(),'u1',now(),now());`;
    writeFileSync(join(dir,'pre5.sql'), pre5);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${join(dir,'pre5.sql')}`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -v ON_ERROR_STOP=1 -f ${mig('0005_work_order_report_review')}`);
    // Existing data still readable after additive migration
    writeFileSync(join(dir,'check.sql'), `SELECT count(*) FROM "WorkOrder" WHERE id='wo1';`);
    const existing = run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -t -A -f ${join(dir,'check.sql')}`);
    if (existing.trim() !== '1') throw new Error('UPGRADE_CHECK_FAILED: ' + existing.trim());
    // Existing submitted report preserved as revision 1 / pending review
    writeFileSync(join(dir,'check2.sql'), `SELECT status::text || '|' || "reviewStatus"::text || '|' || "workDone" FROM "WorkOrderReport" WHERE id='rep1';`);
    const rep = run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -t -A -f ${join(dir,'check2.sql')}`).trim();
    if (rep !== 'SUBMITTED|PENDING_OFFICE_REVIEW|Altarbeit') throw new Error('UPGRADE_REPORT_PRESERVE_FAILED: ' + rep);
    writeFileSync(join(dir,'check3.sql'), `SELECT "revisionNo"::text || '|' || status::text || '|' || "reviewStatus"::text || '|' || "workDone" FROM "WorkOrderReportRevision" WHERE "reportId"='rep1';`);
    const rev = run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_upgrade -t -A -f ${join(dir,'check3.sql')}`).trim();
    if (rev !== '1|SUBMITTED|PENDING_OFFICE_REVIEW|Altarbeit') throw new Error('UPGRADE_REVISION_PRESERVE_FAILED: ' + rev);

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
    const [admin, buero, monteur1, monteur2] = await Promise.all([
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

    const customer = await prisma.customer.create({ data: { firstName:'Max', lastName:'Mustermann', email:'max@example.test' } });
    const property = await prisma.property.create({ data: { customerId: customer.id, name:'Haus', street:'S1', zip:'12345', city:'Berlin', country:'DE' } });
    const asset = await prisma.asset.create({ data: { propertyId: property.id, type:'Heizung', model:'X1', serialNumber:'SN1' } });
    const sc = await prisma.serviceCase.create({ data: { customerId: customer.id, propertyId: property.id, assetId: asset.id, title:'Heizung defekt', description:'Kein Warmwasser', priority:'HIGH', source:'PHONE' } });
    const wo = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'Reparatur', status:'PLANNED' } });
    const appt = await prisma.appointment.create({ data: { workOrderId: wo.id, startAt: new Date('2026-12-20T08:00:00Z'), endAt: new Date('2026-12-20T09:00:00Z'), status:'CONFIRMED', notes:'Klingeln' } });
    const woForeign = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'Fremd', status:'PLANNED', assignedUserId: monteur2.id } });

    app = await buildApp();
    const login = async (email:string, fp:string) => {
      const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: fp } });
      assert.equal(r.statusCode, 200);
      return { token: r.json().token as string, user: r.json().user };
    };
    const adminA = await login('admin@maas.local','fp-admin-0001');
    const bueroA = await login('buero@maas.local','fp-buero-0001');
    const m1A = await login('m1@maas.local','fp-m1-000001');
    const m2A = await login('m2@maas.local','fp-m2-000001');
    const h = (t:string) => ({ authorization: `Bearer ${t}` });

    await t.test('office assigns order; assignee can read; foreign monteur cannot read/change (manipulated IDs)', async () => {
      const users = await app.inject({ method:'GET', url:'/users/assignable', headers:h(bueroA.token) });
      assert.equal(users.statusCode, 200);
      assert.ok(users.json().items.some((u:any)=>u.id===monteur1.id));

      // assign
      const assign = await app.inject({ method:'PATCH', url:`/work-orders/${wo.id}`, headers:h(bueroA.token), payload:{ assignedUserId: monteur1.id, expectedUpdatedAt: (await prisma.workOrder.findUnique({where:{id:wo.id}})).updatedAt.toISOString() } });
      assert.equal(assign.statusCode, 200);
      assert.equal(assign.json().assignedUserId, monteur1.id);

      // assigned monteur sees own list/detail
      const list = await app.inject({ method:'GET', url:'/work-orders', headers:h(m1A.token) });
      assert.equal(list.statusCode, 200);
      const ids = list.json().items.map((x:any)=>x.id);
      assert.ok(ids.includes(wo.id));
      assert.ok(!ids.includes(woForeign.id));

      const detail = await app.inject({ method:'GET', url:`/work-orders/${wo.id}`, headers:h(m1A.token) });
      assert.equal(detail.statusCode, 200);
      assert.equal(detail.json().serviceCase.customer.lastName, 'Mustermann');
      assert.equal(detail.json().serviceCase.asset.serialNumber, 'SN1');
      assert.ok(Array.isArray(detail.json().appointments));

      // foreign monteur cannot read by guessed ID
      const foreignDetail = await app.inject({ method:'GET', url:`/work-orders/${wo.id}`, headers:h(m2A.token) });
      assert.equal(foreignDetail.statusCode, 404);

      // foreign monteur cannot mutate by guessed ID
      const foreignStart = await app.inject({ method:'POST', url:`/work-orders/${wo.id}/start`, headers:h(m2A.token), payload:{ expectedUpdatedAt: detail.json().updatedAt } });
      assert.equal(foreignStart.statusCode, 404);
      const foreignDraft = await app.inject({ method:'PUT', url:`/work-orders/${wo.id}/report/draft`, headers:h(m2A.token), payload:{ workDone:'x' } });
      assert.equal(foreignDraft.statusCode, 404);
      const foreignSubmit = await app.inject({ method:'POST', url:`/work-orders/${wo.id}/report/submit`, headers:h(m2A.token), payload:{ workDone:'x' } });
      assert.equal(foreignSubmit.statusCode, 404);

      // manipulated non-existent ID
      const bad = await app.inject({ method:'GET', url:`/work-orders/00000000-0000-0000-0000-000000000000`, headers:h(m1A.token) });
      assert.equal(bad.statusCode, 404);
    });

    await t.test('draft save, reload, submit; office sees feedback; no case closure', async () => {
      const detail0 = (await app.inject({ method:'GET', url:`/work-orders/${wo.id}`, headers:h(m1A.token) })).json();
      // start
      const started = await app.inject({ method:'POST', url:`/work-orders/${wo.id}/start`, headers:h(m1A.token), payload:{ expectedUpdatedAt: detail0.updatedAt } });
      assert.equal(started.statusCode, 200);
      assert.equal(started.json().status, 'IN_PROGRESS');

      // invalid time
      const badTime = await app.inject({ method:'PUT', url:`/work-orders/${wo.id}/report/draft`, headers:h(m1A.token), payload:{ workDone:'A', startedAt:'2026-12-20T10:00:00.000Z', endedAt:'2026-12-20T09:00:00.000Z' } });
      assert.equal(badTime.statusCode, 400);

      // draft save
      const d1 = await app.inject({ method:'PUT', url:`/work-orders/${wo.id}/report/draft`, headers:h(m1A.token), payload:{ workDone:'Arbeit begonnen', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:30:00.000Z', durationMinutes:90, openIssues:'Dichtung fehlt' } });
      assert.equal(d1.statusCode, 200);
      assert.equal(d1.json().status, 'DRAFT');
      const draftV1 = d1.json().updatedAt;

      // reload shows draft
      const detailDraft = (await app.inject({ method:'GET', url:`/work-orders/${wo.id}`, headers:h(m1A.token) })).json();
      assert.equal(detailDraft.report.status, 'DRAFT');
      assert.equal(detailDraft.report.openIssues, 'Dichtung fehlt');

      // version conflict on stale draft update
      const stale = await app.inject({ method:'PUT', url:`/work-orders/${wo.id}/report/draft`, headers:h(m1A.token), payload:{ workDone:'ALT', expectedUpdatedAt: '2000-01-01T00:00:00.000Z' } });
      assert.equal(stale.statusCode, 409);
      const afterStale = await prisma.workOrderReport.findUnique({ where: { workOrderId: wo.id } });
      assert.equal(afterStale?.workDone, 'Arbeit begonnen'); // no lost data

      // submit
      const sub = await app.inject({ method:'POST', url:`/work-orders/${wo.id}/report/submit`, headers:h(m1A.token), payload:{ workDone:'Arbeit erledigt', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:30:00.000Z', durationMinutes:90, openIssues:'Dichtung fehlt', expectedUpdatedAt: draftV1 } });
      assert.equal(sub.statusCode, 200);
      assert.equal(sub.json().status, 'SUBMITTED');
      assert.ok(sub.json().submittedAt);

      // no silent edits after submission
      const editAfter = await app.inject({ method:'PUT', url:`/work-orders/${wo.id}/report/draft`, headers:h(m1A.token), payload:{ workDone:'Manipulation', expectedUpdatedAt: sub.json().updatedAt } });
      assert.equal(editAfter.statusCode, 409);

      // office sees feedback
      const office = await app.inject({ method:'GET', url:`/work-orders/${wo.id}`, headers:h(bueroA.token) });
      assert.equal(office.statusCode, 200);
      assert.equal(office.json().report.status, 'SUBMITTED');
      assert.equal(office.json().report.openIssues, 'Dichtung fehlt');
      assert.equal(office.json().status, 'DONE'); // field completion, not service case closure

      // service case not closed
      const caseRow = await prisma.serviceCase.findUnique({ where: { id: sc.id } });
      assert.notEqual(caseRow?.status, 'DONE');
      assert.notEqual(caseRow?.status, 'CANCELLED');
    });

    await t.test('duplicate/parallel submit creates no duplicate report', async () => {
      // create fresh order assigned to m1
      const wo2 = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'Parallel', status:'IN_PROGRESS', assignedUserId: monteur1.id } });
      const draft = await app.inject({ method:'PUT', url:`/work-orders/${wo2.id}/report/draft`, headers:h(m1A.token), payload:{ workDone:'P', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:00:00.000Z', durationMinutes:60 } });
      assert.equal(draft.statusCode, 200);
      const v = draft.json().updatedAt;

      const payload = { workDone:'P done', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:00:00.000Z', durationMinutes:60, expectedUpdatedAt: v };
      const [r1, r2] = await Promise.all([
        app.inject({ method:'POST', url:`/work-orders/${wo2.id}/report/submit`, headers:h(m1A.token), payload }),
        app.inject({ method:'POST', url:`/work-orders/${wo2.id}/report/submit`, headers:h(m1A.token), payload }),
      ]);
      assert.ok([200,409].includes(r1.statusCode));
      assert.ok([200,409].includes(r2.statusCode));
      // at least one success
      assert.ok(r1.statusCode === 200 || r2.statusCode === 200);
      const reports = await prisma.workOrderReport.findMany({ where: { workOrderId: wo2.id } });
      assert.equal(reports.length, 1);
      assert.equal(reports[0].status, 'SUBMITTED');

      // repeated submit is idempotent
      const again = await app.inject({ method:'POST', url:`/work-orders/${wo2.id}/report/submit`, headers:h(m1A.token), payload: { workDone:'ignored', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:00:00.000Z', durationMinutes:60, expectedUpdatedAt: v } });
      assert.equal(again.statusCode, 200);
      assert.equal(again.json().idempotent, true);
      const reports2 = await prisma.workOrderReport.findMany({ where: { workOrderId: wo2.id } });
      assert.equal(reports2.length, 1);
    });

    await t.test('submit rollback atomicity on mid-transaction failure', async () => {
      const wo3 = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'Rollback', status:'IN_PROGRESS', assignedUserId: monteur1.id } });
      const draft = await app.inject({ method:'PUT', url:`/work-orders/${wo3.id}/report/draft`, headers:h(m1A.token), payload:{ workDone:'X', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:00:00.000Z', durationMinutes:60, openIssues:'offen' } });
      const v = draft.json().updatedAt;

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
        const res = await app.inject({ method:'POST', url:`/work-orders/${wo3.id}/report/submit`, headers:h(m1A.token), payload:{ workDone:'X done', startedAt:'2026-12-20T08:00:00.000Z', endedAt:'2026-12-20T09:00:00.000Z', durationMinutes:60, openIssues:'offen', expectedUpdatedAt: v } });
        assert.equal(res.statusCode, 500);
      } finally {
        prisma.$transaction = originalTx;
      }

      const woAfter = await prisma.workOrder.findUnique({ where: { id: wo3.id }, include: { report: true } });
      assert.equal(woAfter?.status, 'IN_PROGRESS'); // not flipped to DONE
      assert.equal(woAfter?.report?.status, 'DRAFT'); // not submitted
      assert.equal(woAfter?.report?.workDone, 'X'); // original draft preserved
    });

    await t.test('invalid assignee / manipulated IDs rejected for assignment', async () => {
      const wo4 = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, summary:'Assign', status:'PLANNED' } });
      const current = await prisma.workOrder.findUnique({ where: { id: wo4.id } });
      // cannot assign to BUERO user (not MONTEUR)
      const bad = await app.inject({ method:'PATCH', url:`/work-orders/${wo4.id}`, headers:h(adminA.token), payload:{ assignedUserId: buero.id, expectedUpdatedAt: current!.updatedAt.toISOString() } });
      assert.equal(bad.statusCode, 400);
      // non-existent
      const bad2 = await app.inject({ method:'PATCH', url:`/work-orders/${wo4.id}`, headers:h(adminA.token), payload:{ assignedUserId: '00000000-0000-0000-0000-000000000000', expectedUpdatedAt: current!.updatedAt.toISOString() } });
      assert.equal(bad2.statusCode, 400);
      const after = await prisma.workOrder.findUnique({ where: { id: wo4.id } });
      assert.equal(after?.assignedUserId, null);
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
