import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) { return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore','pipe','pipe'] }); }

test('MAAS ETAPPE 3: PO draft + goods receipt (partial/idempotent/conflict/parallel/overdelivery)', { timeout: 300000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-rec-'));
  const data = join(dir, 'data'); const port = 55566; const bin='/usr/lib/postgresql/17/bin';
  let app:any; let prisma:any;
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${dir}/pg.log start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    const mig = (n: string) => new URL(`../../../packages/db/prisma/migrations/${n}/migration.sql`, import.meta.url).pathname;
    for (const m of ['0001_init','0002_workflow_job_engine','0003_workflow_start_idempotency','0004_work_order_report','0005_work_order_report_review','0006_quote_drafts','0007_quote_versions','0008_invoice_drafts_payments','0009_payment_allocation_correction_ref','0010_payment_record_reversal','0011_material_ledger']) run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig(m)}`);
    process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/maas_test?schema=public`;
    process.env.MAAS_JWT_SECRET='test-jwt-secret-0123456789abcdef-VALID-LOCAL';
    process.env.MAAS_DEVICE_ENROLL_SECRET='test-device-enroll-secret-LOCAL-01';
    process.env.MAAS_ALLOW_PUBLIC_REGISTRATION='false'; process.env.MAAS_CALL_RECORDING_DEFAULT='false'; process.env.MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION='false';
    const { buildApp, hashPassword } = await import('./app.js'); ({ prisma } = await import('@maas/db'));
    const adminRole = await prisma.role.create({ data:{ name:'ADMIN', description:'a' } });
    const pw = hashPassword('testpass123');
    await prisma.user.create({ data:{ email:'admin@maas.local', displayName:'Admin', passwordHash:pw, roleId:adminRole.id } });
    await prisma.device.create({ data:{ name:'A', deviceType:'desktop', fingerprint:'fp-admin-0001', status:'ACTIVE' } });
    const supplier = await prisma.supplier.create({ data:{ name:'Supp' } });
    const mat = await prisma.material.create({ data:{ sku:'MAT-R', name:'Ventil', unit:'Stk', supplierId:supplier.id, purchasePriceCents:500 } });
    app = await buildApp();
    const login = await app.inject({ method:'POST', url:'/auth/login', payload:{ email:'admin@maas.local', password:'testpass123', deviceFingerprint:'fp-admin-0001' } });
    const tok = login.json().token; const h = { authorization:`Bearer ${tok}` };

    const poRes = await app.inject({ method:'POST', url:'/purchase-orders', headers:h, payload:{ supplierId:supplier.id, notes:'intern', idempotencyKey:'po-000001', lines:[{ materialId:mat.id, quantity:'10.000', unitCostCents:123 }] } });
    assert.equal(poRes.statusCode,200);
    const po = poRes.json();

    const r1 = await app.inject({ method:'POST', url:`/purchase-orders/${po.id}/receipts`, headers:h, payload:{ idempotencyKey:'gr-000001', lines:[{ purchaseOrderLineId: po.lines[0].id, quantity:'4.000' }] } });
    assert.equal(r1.statusCode,200);
    const r1b = await app.inject({ method:'POST', url:`/purchase-orders/${po.id}/receipts`, headers:h, payload:{ idempotencyKey:'gr-000001', lines:[{ purchaseOrderLineId: po.lines[0].id, quantity:'4.000' }] } });
    assert.equal(r1b.statusCode,200);
    assert.equal(r1.json().id, r1b.json().id); // idempotent

    const over = await app.inject({ method:'POST', url:`/purchase-orders/${po.id}/receipts`, headers:h, payload:{ idempotencyKey:'gr-000002', lines:[{ purchaseOrderLineId: po.lines[0].id, quantity:'7.000' }] } });
    assert.equal(over.statusCode,409); // over-delivery

    // same key, different input => conflict (no silent mismatched return)
    const diff = await app.inject({ method:'POST', url:`/purchase-orders/${po.id}/receipts`, headers:h, payload:{ idempotencyKey:'gr-000001', lines:[{ purchaseOrderLineId: po.lines[0].id, quantity:'3.000' }] } });
    assert.equal(diff.statusCode,409);
    assert.equal(diff.json().error, 'IDEMPOTENCY_CONFLICT');

    // parallel partial receipts cannot over-deliver remaining quantity (remaining 6.000)
    const [p1,p2] = await Promise.all([
      app.inject({ method:'POST', url:`/purchase-orders/${po.id}/receipts`, headers:h, payload:{ idempotencyKey:'gr-par-a', lines:[{ purchaseOrderLineId: po.lines[0].id, quantity:'4.000' }] } }),
      app.inject({ method:'POST', url:`/purchase-orders/${po.id}/receipts`, headers:h, payload:{ idempotencyKey:'gr-par-b', lines:[{ purchaseOrderLineId: po.lines[0].id, quantity:'4.000' }] } }),
    ]);
    const pCodes = [p1.statusCode,p2.statusCode].sort();
    assert.deepEqual(pCodes, [200,409], `expected one success and one conflict, got ${pCodes}`);

    const poAfter = await prisma.purchaseOrder.findUnique({ where:{ id: po.id }, include:{ lines:true } });
    assert.equal(poAfter?.lines[0].receivedQtyMilli, 8000); // 4000 initial + 4000 winner only
    assert.equal(poAfter?.status, 'PARTIALLY_RECEIVED');

    const stock = await prisma.materialStock.findUnique({ where:{ materialId: mat.id } });
    assert.equal(stock?.physicalQtyMilli, 8000); // only first + one parallel receipt applied
    const moves = await prisma.materialMovement.findMany({ where:{ materialId: mat.id }, orderBy:{ createdAt:'asc' } });
    assert.equal(moves.length, 2);
    assert.ok(moves.every((m:any)=>m.unitCostCents === 123 && m.type === 'ACCESS'));
    const receipts = await prisma.goodsReceipt.findMany({ where:{ purchaseOrderId: po.id } });
    assert.equal(receipts.length, 2); // original + one parallel winner

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir,{recursive:true,force:true});
  }
});
