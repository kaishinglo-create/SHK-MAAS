import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] });
}

test('MAAS ETAPPE 3: material ledger/reservations/receipts', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-mat-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55556;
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
    const [adminRole, monteurRole] = await Promise.all([
      prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } }),
      prisma.role.create({ data: { name: 'MONTEUR', description: 'm' } }),
    ]);
    const pw = hashPassword('testpass123');
    const [admin, tech] = await Promise.all([
      prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: pw, roleId: adminRole.id } }),
      prisma.user.create({ data: { email:'tech@maas.local', displayName:'Tech', passwordHash: pw, roleId: monteurRole.id } }),
    ]);
    await prisma.device.createMany({ data: [
      { name:'AdminPC', deviceType:'desktop', fingerprint:'fp-admin-0001', status:'ACTIVE' },
      { name:'TechM', deviceType:'mobile', fingerprint:'fp-tech-0001', status:'ACTIVE' },
    ]});
    const customer = await prisma.customer.create({ data: { firstName:'Max', lastName:'M' } });
    const sc = await prisma.serviceCase.create({ data: { customerId: customer.id, title:'Fall', description:'D' } });
    const wo = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, status:'PLANNED', assignedUserId: tech.id } });
    const woOther = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, status:'PLANNED' } });
    const supplier = await prisma.supplier.create({ data: { name:'Lieferant 1' } });
    const mat = await prisma.material.create({ data: { sku:'MAT-1', name:'Rohr', unit:'Stk', supplierId: supplier.id, purchasePriceCents: 1000, salePriceCents: 1500 } });
    app = await buildApp();
    const login = async (email:string, fp:string) => { const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: fp } }); assert.equal(r.statusCode,200); return r.json().token as string; };
    const adminT = await login('admin@maas.local','fp-admin-0001');
    const techT = await login('tech@maas.local','fp-tech-0001');
    const h = (tok:string) => ({ authorization: `Bearer ${tok}` });

    await t.test('access -> reserve -> consume -> partial return (historical cost kept)', async () => {
      const acc = await app.inject({ method:'POST', url:'/material-movements', headers:h(adminT), payload:{ materialId:mat.id, type:'ACCESS', quantity:'10.000', unitCostCents:1000, idempotencyKey:'acc-000001' } });
      assert.equal(acc.statusCode,200);
      const resv = await app.inject({ method:'POST', url:'/material-reservations', headers:h(adminT), payload:{ materialId:mat.id, workOrderId:wo.id, quantity:'4.000', idempotencyKey:'res-000001' } });
      assert.equal(resv.statusCode,200);
      const stock1 = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      assert.equal(stock1?.physicalQtyMilli, 10000);
      assert.equal(stock1?.reservedQtyMilli, 4000);

      const cons = await app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload:{ materialId:mat.id, type:'CONSUMPTION', quantity:'2.000', workOrderId:wo.id, reservationId: resv.json().id, idempotencyKey:'con-000001' } });
      assert.equal(cons.statusCode,200);
      assert.equal(cons.json().unitCostCents, 1000); // snapshot from material
      const stock2 = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      assert.equal(stock2?.physicalQtyMilli, 8000);
      assert.equal(stock2?.reservedQtyMilli, 2000);

      // change material master price - historical movement must remain unchanged
      await prisma.material.update({ where:{ id: mat.id }, data:{ purchasePriceCents: 9999 } });
      const ret = await app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload:{ materialId:mat.id, type:'RETURN', quantity:'1.000', workOrderId:wo.id, sourceMovementId: cons.json().id, idempotencyKey:'ret-000001' } });
      assert.equal(ret.statusCode,200);
      assert.equal(ret.json().unitCostCents, 1000); // historical cost from consumption
      const consStored = await prisma.materialMovement.findUnique({ where:{ id: cons.json().id } });
      assert.equal(consStored?.unitCostCents, 1000);
      const stock3 = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      assert.equal(stock3?.physicalQtyMilli, 9000);
      assert.equal(stock3?.reservedQtyMilli, 2000);
    });

    await t.test('release unused reservation does not change physical stock', async () => {
      const before = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      const resv = await app.inject({ method:'POST', url:'/material-reservations', headers:h(adminT), payload:{ materialId:mat.id, workOrderId:wo.id, quantity:'1.000', idempotencyKey:'res-rel-001' } });
      assert.equal(resv.statusCode,200);
      const mid = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      assert.equal(mid?.physicalQtyMilli, before?.physicalQtyMilli);
      assert.equal((mid?.reservedQtyMilli||0), (before?.reservedQtyMilli||0) + 1000);
      const rel = await app.inject({ method:'POST', url:`/material-reservations/${resv.json().id}/release`, headers:h(adminT), payload:{ } });
      assert.equal(rel.statusCode,200);
      const after = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      assert.equal(after?.physicalQtyMilli, before?.physicalQtyMilli);
      assert.equal(after?.reservedQtyMilli, before?.reservedQtyMilli);
    });

    await t.test('parallel reservations cannot overbook available stock', async () => {
      // available currently 7000 milli (9.000 physical - 2.000 reserved)
      const [a,b] = await Promise.all([
        app.inject({ method:'POST', url:'/material-reservations', headers:h(adminT), payload:{ materialId:mat.id, workOrderId:wo.id, quantity:'5.000', idempotencyKey:'res-par-a' } }),
        app.inject({ method:'POST', url:'/material-reservations', headers:h(adminT), payload:{ materialId:mat.id, workOrderId:wo.id, quantity:'5.000', idempotencyKey:'res-par-b' } }),
      ]);
      const codes = [a.statusCode,b.statusCode].sort();
      assert.deepEqual(codes,[200,409]);
      const stock = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      assert.equal(stock?.reservedQtyMilli, 7000); // 2000 existing + 5000 milli winner
      assert.equal(stock?.physicalQtyMilli, 9000);
    });

    await t.test('idempotent duplicate + different payload conflict', async () => {
      const payload = { materialId:mat.id, type:'ACCESS', quantity:'1.000', unitCostCents:1000, idempotencyKey:'acc-idem-1' };
      const r1 = await app.inject({ method:'POST', url:'/material-movements', headers:h(adminT), payload });
      const r2 = await app.inject({ method:'POST', url:'/material-movements', headers:h(adminT), payload });
      assert.equal(r1.statusCode,200); assert.equal(r2.statusCode,200);
      assert.equal(r1.json().id, r2.json().id);
      const diff = await app.inject({ method:'POST', url:'/material-movements', headers:h(adminT), payload:{ ...payload, quantity:'2.000' } });
      assert.equal(diff.statusCode,409);
    });

    await t.test('unauthorized / foreign work order rejected', async () => {
      const r = await app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload:{ materialId:mat.id, type:'CONSUMPTION', quantity:'1.000', workOrderId:woOther.id, idempotencyKey:'con-foreign-1' } });
      assert.equal(r.statusCode,403);
    });

    await t.test('return cannot exceed consumed cumulatively', async () => {
      // find an existing consumption
      const cons = await prisma.materialMovement.findFirst({ where:{ type:'CONSUMPTION', workOrderId: wo.id, materialId: mat.id } });
      assert.ok(cons);
      const over = await app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload:{ materialId:mat.id, type:'RETURN', quantity:'999.000', workOrderId:wo.id, sourceMovementId: cons!.id, idempotencyKey:'ret-over-1' } });
      assert.equal(over.statusCode,409);
    });

    await t.test('parallel consumptions cannot overbook available stock', async () => {
      // state after previous tests: physical 10000, reserved 7000, available 3000
      const before = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      assert.equal(before?.physicalQtyMilli, 10000);
      assert.equal(before?.reservedQtyMilli, 7000);
      const [a,b] = await Promise.all([
        app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload:{ materialId:mat.id, type:'CONSUMPTION', quantity:'2.000', workOrderId:wo.id, idempotencyKey:'con-par-a' } }),
        app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload:{ materialId:mat.id, type:'CONSUMPTION', quantity:'2.000', workOrderId:wo.id, idempotencyKey:'con-par-b' } }),
      ]);
      const codes = [a.statusCode,b.statusCode].sort();
      assert.deepEqual(codes, [200,409], `expected one success and one conflict, got ${codes}`);
      const after = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      assert.equal(after?.physicalQtyMilli, 8000); // only one 2.000 consumption applied
      assert.equal(after?.reservedQtyMilli, 7000); // unreserved consumption must not touch reservation
      const moves = await prisma.materialMovement.findMany({ where: { idempotencyKey: { in: ['con-par-a','con-par-b'] } } });
      assert.equal(moves.length, 1);
    });

    await t.test('parallel returns cannot exceed source consumption cumulatively', async () => {
      const cons = await prisma.materialMovement.findFirst({ where:{ type:'CONSUMPTION', workOrderId: wo.id, materialId: mat.id, idempotencyKey:'con-000001' } });
      assert.ok(cons);
      const returnedBefore = await prisma.materialMovement.aggregate({ where:{ sourceMovementId: cons!.id, type:'RETURN' }, _sum:{ quantityMilli:true } });
      const remaining = cons!.quantityMilli - (returnedBefore._sum.quantityMilli || 0);
      assert.equal(remaining, 1000); // 2.000 consumed, 1.000 already returned
      const stockBefore = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });

      const [a,b] = await Promise.all([
        app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload:{ materialId:mat.id, type:'RETURN', quantity:'1.000', workOrderId:wo.id, sourceMovementId: cons!.id, idempotencyKey:'ret-par-a' } }),
        app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload:{ materialId:mat.id, type:'RETURN', quantity:'1.000', workOrderId:wo.id, sourceMovementId: cons!.id, idempotencyKey:'ret-par-b' } }),
      ]);
      const codes = [a.statusCode,b.statusCode].sort();
      assert.deepEqual(codes, [200,409], `expected one success and one conflict, got ${codes}`);

      const returnedAfter = await prisma.materialMovement.aggregate({ where:{ sourceMovementId: cons!.id, type:'RETURN' }, _sum:{ quantityMilli:true } });
      assert.equal(returnedAfter._sum.quantityMilli, cons!.quantityMilli, 'total returned must not exceed consumed');
      const stockAfter = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
      assert.equal((stockAfter?.physicalQtyMilli||0), (stockBefore?.physicalQtyMilli||0) + 1000, 'only one return may increase stock');
      const returnMoves = await prisma.materialMovement.findMany({ where:{ idempotencyKey: { in: ['ret-par-a','ret-par-b'] } } });
      assert.equal(returnMoves.length, 1);
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
