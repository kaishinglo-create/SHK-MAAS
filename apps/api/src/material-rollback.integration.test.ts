import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
}

test('MAAS ETAPPE 2/3: rollback against real PostgreSQL (material + receipt)', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-rb-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55576;
  const bin = '/usr/lib/postgresql/17/bin';
  let app: any;
  let prisma: any;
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
    const customer = await prisma.customer.create({ data: { firstName:'Max', lastName:'Rollback' } });
    const sc = await prisma.serviceCase.create({ data: { customerId: customer.id, title:'Rollbackfall', description:'D' } });
    const wo = await prisma.workOrder.create({ data: { serviceCaseId: sc.id, status:'PLANNED', assignedUserId: tech.id } });
    const supplier = await prisma.supplier.create({ data: { name:'Lieferant RB' } });
    const mat = await prisma.material.create({ data: { sku:'MAT-RB', name:'Rohr RB', unit:'Stk', supplierId: supplier.id, purchasePriceCents: 1000, salePriceCents: 1500 } });

    app = await buildApp();
    const login = async (email:string, fp:string) => { const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: fp } }); assert.equal(r.statusCode,200); return r.json().token as string; };
    const adminT = await login('admin@maas.local','fp-admin-0001');
    const techT = await login('tech@maas.local','fp-tech-0001');
    const h = (tok:string) => ({ authorization: `Bearer ${tok}` });

    // seed stock + reservation
    const acc = await app.inject({ method:'POST', url:'/material-movements', headers:h(adminT), payload:{ materialId:mat.id, type:'ACCESS', quantity:'10.000', unitCostCents:1000, idempotencyKey:'rb-acc-seed-1' } });
    assert.equal(acc.statusCode,200);
    const resv = await app.inject({ method:'POST', url:'/material-reservations', headers:h(adminT), payload:{ materialId:mat.id, workOrderId:wo.id, quantity:'4.000', idempotencyKey:'rb-resv-seed-1' } });
    assert.equal(resv.statusCode,200);

    await t.test('a) material movement/stock change rolls back completely after injected fault; retry books exactly once', async () => {
      const beforeStock = await prisma.materialStock.findUnique({ where: { materialId: mat.id } });
      const beforeResv = await prisma.materialReservation.findUnique({ where: { id: resv.json().id } });
      const beforeMoves = await prisma.materialMovement.count({ where: { materialId: mat.id } });
      const beforeAudits = await prisma.auditLog.count({ where: { entity: 'material_movement', action: 'material.consumed' } });

      const originalTx = prisma.$transaction.bind(prisma);
      let injected = false;
      (prisma as any).$transaction = async (arg: any, ...rest: any[]) => {
        if (typeof arg === 'function') {
          return originalTx(async (tx: any) => {
            const origCreate = tx.materialMovement.create.bind(tx.materialMovement);
            let once = false;
            tx.materialMovement.create = async (args: any) => {
              const res = await origCreate(args);
              // inject after a CONSUMPTION movement write has happened inside tx
              if (!once && args?.data?.type === 'CONSUMPTION') {
                once = true;
                injected = true;
                throw new Error('INJECTED_AFTER_MATERIAL_MOVEMENT_CREATE');
              }
              return res;
            };
            return arg(tx);
          }, ...rest);
        }
        return originalTx(arg, ...rest);
      };

      const payload = { materialId:mat.id, type:'CONSUMPTION', quantity:'2.000', workOrderId:wo.id, reservationId: resv.json().id, idempotencyKey:'rb-con-fault-1' };
      const r = await app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload });
      (prisma as any).$transaction = originalTx;
      assert.equal(injected, true);
      assert.equal(r.statusCode, 500); // injected error surfaces as internal error

      const afterStock = await prisma.materialStock.findUnique({ where: { materialId: mat.id } });
      const afterResv = await prisma.materialReservation.findUnique({ where: { id: resv.json().id } });
      const afterMoves = await prisma.materialMovement.count({ where: { materialId: mat.id } });
      const afterAudits = await prisma.auditLog.count({ where: { entity: 'material_movement', action: 'material.consumed' } });
      const maybeMovement = await prisma.materialMovement.findUnique({ where: { idempotencyKey: 'rb-con-fault-1' } });

      assert.deepEqual(afterStock, beforeStock, 'stock must be unchanged after rollback');
      assert.deepEqual(afterResv, beforeResv, 'reservation must be unchanged after rollback');
      assert.equal(afterMoves, beforeMoves, 'no movement row may be committed');
      assert.equal(afterAudits, beforeAudits, 'no audit row may be committed');
      assert.equal(maybeMovement, null, 'idempotency key must not be committed on rollback');

      // Retry must succeed exactly once
      const retry = await app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload });
      assert.equal(retry.statusCode, 200);
      const retry2 = await app.inject({ method:'POST', url:'/material-movements', headers:h(techT), payload });
      assert.equal(retry2.statusCode, 200);
      assert.equal(retry2.json().id, retry.json().id, 'same key retries return same committed result');

      const finalStock = await prisma.materialStock.findUnique({ where: { materialId: mat.id } });
      const finalResv = await prisma.materialReservation.findUnique({ where: { id: resv.json().id } });
      const finalMoves = await prisma.materialMovement.findMany({ where: { idempotencyKey: 'rb-con-fault-1' } });
      assert.equal(finalStock?.physicalQtyMilli, (beforeStock?.physicalQtyMilli ?? 0) - 2000);
      assert.equal(finalStock?.reservedQtyMilli, (beforeStock?.reservedQtyMilli ?? 0) - 2000);
      assert.equal(finalResv?.remainingMilli, (beforeResv?.remainingMilli ?? 0) - 2000);
      assert.equal(finalMoves.length, 1, 'exactly one movement committed after retry');
    });

    await t.test('b) goods receipt/order progress/stock access roll back completely after injected fault; retry books exactly once', async () => {
      const poRes = await app.inject({ method:'POST', url:'/purchase-orders', headers:h(adminT), payload:{ supplierId:supplier.id, notes:'rollback-po', idempotencyKey:'rb-po-0001', lines:[{ materialId:mat.id, quantity:'5.000', unitCostCents:777 }] } });
      assert.equal(poRes.statusCode,200);
      const po = poRes.json();
      const lineId = po.lines[0].id;

      const beforeStock = await prisma.materialStock.findUnique({ where: { materialId: mat.id } });
      const beforePo = await prisma.purchaseOrder.findUnique({ where: { id: po.id }, include: { lines: true } });
      const beforeReceipts = await prisma.goodsReceipt.count({ where: { purchaseOrderId: po.id } });
      const beforeReceiptLines = await prisma.goodsReceiptLine.count({ where: { purchaseOrderLine: { purchaseOrderId: po.id } } });
      const beforeAccessMoves = await prisma.materialMovement.count({ where: { materialId: mat.id, type:'ACCESS', note: `Wareneingang PO ${po.id}` } });
      const beforeAudits = await prisma.auditLog.count({ where: { entity:'goods_receipt', action:'goods_receipt.created' } });

      const originalTx = prisma.$transaction.bind(prisma);
      let injected = false;
      (prisma as any).$transaction = async (arg: any, ...rest: any[]) => {
        if (typeof arg === 'function') {
          return originalTx(async (tx: any) => {
            const origCreate = tx.materialMovement.create.bind(tx.materialMovement);
            let once = false;
            tx.materialMovement.create = async (args: any) => {
              const res = await origCreate(args);
              // inject after ACCESS movement for goods receipt was written but before PO line/status/audit commit
              if (!once && args?.data?.type === 'ACCESS' && args?.data?.goodsReceiptLineId) {
                once = true;
                injected = true;
                throw new Error('INJECTED_AFTER_RECEIPT_MOVEMENT_CREATE');
              }
              return res;
            };
            return arg(tx);
          }, ...rest);
        }
        return originalTx(arg, ...rest);
      };

      const payload = { idempotencyKey:'rb-gr-fault-1', lines:[{ purchaseOrderLineId: lineId, quantity:'2.000' }] };
      const r = await app.inject({ method:'POST', url:`/purchase-orders/${po.id}/receipts`, headers:h(adminT), payload });
      (prisma as any).$transaction = originalTx;
      assert.equal(injected, true);
      assert.equal(r.statusCode, 500);

      const afterStock = await prisma.materialStock.findUnique({ where: { materialId: mat.id } });
      const afterPo = await prisma.purchaseOrder.findUnique({ where: { id: po.id }, include: { lines: true } });
      const afterReceipts = await prisma.goodsReceipt.count({ where: { purchaseOrderId: po.id } });
      const afterReceiptLines = await prisma.goodsReceiptLine.count({ where: { purchaseOrderLine: { purchaseOrderId: po.id } } });
      const afterAccessMoves = await prisma.materialMovement.count({ where: { materialId: mat.id, type:'ACCESS', note: `Wareneingang PO ${po.id}` } });
      const afterAudits = await prisma.auditLog.count({ where: { entity:'goods_receipt', action:'goods_receipt.created' } });
      const maybeReceipt = await prisma.goodsReceipt.findUnique({ where: { idempotencyKey: 'rb-gr-fault-1' } });

      assert.deepEqual(afterStock, beforeStock, 'stock must be unchanged after rollback');
      assert.deepEqual(afterPo, beforePo, 'PO/order progress must be unchanged after rollback');
      assert.equal(afterReceipts, beforeReceipts, 'no goods receipt may be committed');
      assert.equal(afterReceiptLines, beforeReceiptLines, 'no goods receipt line may be committed');
      assert.equal(afterAccessMoves, beforeAccessMoves, 'no access movement may be committed');
      assert.equal(afterAudits, beforeAudits, 'no audit row may be committed');
      assert.equal(maybeReceipt, null, 'idempotency key must not be committed on rollback');

      // Retry must succeed exactly once
      const retry = await app.inject({ method:'POST', url:`/purchase-orders/${po.id}/receipts`, headers:h(adminT), payload });
      if (retry.statusCode !== 200) throw new Error('RETRY_BODY=' + JSON.stringify(retry.json()));
      assert.equal(retry.statusCode, 200);
      const retry2 = await app.inject({ method:'POST', url:`/purchase-orders/${po.id}/receipts`, headers:h(adminT), payload });
      assert.equal(retry2.statusCode, 200);
      assert.equal(retry2.json().id, retry.json().id);

      const finalStock = await prisma.materialStock.findUnique({ where: { materialId: mat.id } });
      const finalPo = await prisma.purchaseOrder.findUnique({ where: { id: po.id }, include: { lines: true } });
      const finalReceipts = await prisma.goodsReceipt.findMany({ where: { idempotencyKey: 'rb-gr-fault-1' } });
      const finalAccessMoves = await prisma.materialMovement.findMany({ where: { materialId: mat.id, type:'ACCESS', goodsReceiptLineId: { not: null }, note: `Wareneingang PO ${po.id}` } });
      assert.equal(finalStock?.physicalQtyMilli, (beforeStock?.physicalQtyMilli ?? 0) + 2000);
      assert.equal(finalPo?.lines[0].receivedQtyMilli, 2000);
      assert.equal(finalPo?.status, 'PARTIALLY_RECEIVED');
      assert.equal(finalReceipts.length, 1);
      assert.equal(finalAccessMoves.length, 1);
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
