import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
}

test('MAAS CORE-FLOW-003: coherent API/DB proof (quote->order->material->report->invoice draft; payment separate)', { timeout: 300000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-cf3-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55596;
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

    // --- FIXTURE PREPARATION (not a tested business transition) ---
    const [adminRole, bueroRole, monteurRole] = await Promise.all([
      prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } }),
      prisma.role.create({ data: { name: 'BUERO', description: 'buero' } }),
      prisma.role.create({ data: { name: 'MONTEUR', description: 'monteur' } }),
    ]);
    const pw = hashPassword('testpass123');
    const [admin, buero, monteur] = await Promise.all([
      prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin', passwordHash: pw, roleId: adminRole.id } }),
      prisma.user.create({ data: { email:'buero@maas.local', displayName:'Buero', passwordHash: pw, roleId: bueroRole.id } }),
      prisma.user.create({ data: { email:'monteur@maas.local', displayName:'Monteur', passwordHash: pw, roleId: monteurRole.id } }),
    ]);
    await prisma.device.createMany({ data: [
      { name:'AdminPC', deviceType:'desktop', fingerprint:'fp-admin-0001', status:'ACTIVE' },
      { name:'BueroPC', deviceType:'desktop', fingerprint:'fp-buero-0001', status:'ACTIVE' },
      { name:'MonteurM', deviceType:'mobile', fingerprint:'fp-monteur-0001', status:'ACTIVE' },
    ]});
    const supplier = await prisma.supplier.create({ data: { name:'Lieferant CF3' } });
    const material = await prisma.material.create({ data: { sku:'CF3-MAT-1', name:'Kupferrohr 15mm', unit:'Stk', supplierId: supplier.id, purchasePriceCents: 1299, salePriceCents: 1999 } });

    app = await buildApp();
    const login = async (email:string, fp:string) => { const r = await app.inject({ method:'POST', url:'/auth/login', payload:{ email, password:'testpass123', deviceFingerprint: fp } }); assert.equal(r.statusCode,200, `login ${email}`); return r.json().token as string; };
    const adminT = await login('admin@maas.local','fp-admin-0001');
    const bueroT = await login('buero@maas.local','fp-buero-0001');
    const monteurT = await login('monteur@maas.local','fp-monteur-0001');
    const h = (tok:string) => ({ authorization: `Bearer ${tok}` });

    // --- BUSINESS TRANSITIONS (real API paths) ---
    await t.test('end-to-end: customer/property/asset -> quote/version/decision -> transfer/assignment -> material consumption -> report/review -> invoice draft with provenance', async () => {
      // 1) Kunde
      const cRes = await app.inject({ method:'POST', url:'/customers', headers:h(bueroT), payload:{ companyName:'Muster GmbH', firstName:'Max', lastName:'Muster', email:'kunde@example.test' } });
      assert.equal(cRes.statusCode,200);
      const customer = cRes.json();

      // 2) Objekt
      const pRes = await app.inject({ method:'POST', url:'/properties', headers:h(bueroT), payload:{ customerId: customer.id, name:'Hauptstandort', address:{ street:'Musterstr. 1', zip:'10115', city:'Berlin', country:'DE' } } });
      assert.equal(pRes.statusCode,200, JSON.stringify(pRes.json()));
      const property = pRes.json();

      // 3) Anlage
      const aRes = await app.inject({ method:'POST', url:'/assets', headers:h(bueroT), payload:{ propertyId: property.id, type:'Gastherme', model:'Vitodens', serialNumber:'SN-CF3-001', notes:'Hersteller: Viessmann' } });
      assert.equal(aRes.statusCode,200, JSON.stringify(aRes.json()));
      const asset = aRes.json();

      // 4) Servicefall (business context for quote/work order)
      const scRes = await app.inject({ method:'POST', url:'/service-cases', headers:h(bueroT), payload:{ customerId: customer.id, propertyId: property.id, assetId: asset.id, title:'Wartung Gastherme', description:'Jährliche Wartung und Dichtungswechsel', priority:'NORMAL', source:'PHONE' } });
      assert.equal(scRes.statusCode,200);
      const serviceCase = scRes.json();

      // 5) Angebot (Draft) + 6) Version/Freigabe
      const qRes = await app.inject({ method:'POST', url:'/quotes', headers:h(bueroT), payload:{ customerId:customer.id, propertyId:property.id, serviceCaseId:serviceCase.id, title:'Angebot Wartung', idempotencyKey:'cf3-quote-001', lines:[{type:'LABOR',description:'Wartung',quantity:'2.000',unit:'Std',unitPriceCents:9500,taxRatePercent:'19.00'},{type:'MATERIAL',description:'Dichtungssatz',quantity:'1.000',unit:'Stk',unitPriceCents:2500,taxRatePercent:'19.00'}] } });
      assert.equal(qRes.statusCode,200);
      const quote = qRes.json();
      const approve = await app.inject({ method:'POST', url:`/quotes/${quote.id}/approve`, headers:h(bueroT), payload:{ expectedUpdatedAt: quote.updatedAt } });
      assert.equal(approve.statusCode,200);
      const version = approve.json();
      assert.equal(version.status,'INTERNALLY_APPROVED');

      // 7) dokumentierte Entscheidung
      const decision = await app.inject({ method:'POST', url:`/quotes/${quote.id}/versions/${version.id}/decision`, headers:h(bueroT), payload:{ decision:'ACCEPTED_DOCUMENTED', decisionDate:'2026-12-17T10:00:00.000Z', decisionReference:'MAIL-CF3-001', decisionNote:'Kunde bestätigt schriftlich per Mail', expectedVersionStatus:'INTERNALLY_APPROVED' } });
      assert.equal(decision.statusCode,200);
      assert.equal(decision.json().status,'ACCEPTED_DOCUMENTED');

      // 8) Übernahme/Transfer -> Auftrag
      const transfer = await app.inject({ method:'POST', url:`/quotes/${quote.id}/versions/${version.id}/transfer`, headers:h(adminT), payload:{ idempotencyKey:'cf3-transfer-001', expectedVersionStatus:'ACCEPTED_DOCUMENTED' } });
      assert.equal(transfer.statusCode,200);
      const workOrder = transfer.json().workOrder;
      assert.ok(workOrder?.id);
      assert.equal(workOrder.serviceCaseId, serviceCase.id);

      // 9) Zuweisung
      const assign = await app.inject({ method:'PATCH', url:`/work-orders/${workOrder.id}`, headers:h(adminT), payload:{ expectedUpdatedAt: workOrder.updatedAt, assignedUserId: monteur.id } });
      assert.equal(assign.statusCode,200);
      assert.equal(assign.json().assignedUserId, monteur.id);

      // Monteur startet (echter Statusübergang) + Materialverbrauch
      const started = await app.inject({ method:'POST', url:`/work-orders/${workOrder.id}/start`, headers:h(monteurT), payload:{ expectedUpdatedAt: assign.json().updatedAt } });
      assert.equal(started.statusCode,200);
      assert.equal(started.json().status,'IN_PROGRESS');

      // Fixture: material access booked by admin (stock preparation, not the tested business consumption)
      const access = await app.inject({ method:'POST', url:'/material-movements', headers:h(adminT), payload:{ materialId: material.id, type:'ACCESS', quantity:'5.000', unitCostCents:1299, idempotencyKey:'cf3-access-001' } });
      assert.equal(access.statusCode,200);

      // 10) Materialverbrauch (business transition via API by assigned monteur)
      const consume = await app.inject({ method:'POST', url:'/material-movements', headers:h(monteurT), payload:{ materialId: material.id, type:'CONSUMPTION', quantity:'2.000', workOrderId: workOrder.id, note:'2 Rohre verbaut', idempotencyKey:'cf3-consume-001' } });
      assert.equal(consume.statusCode,200);
      assert.equal(consume.json().workOrderId, workOrder.id);

      // 11) Leistungsbericht Entwurf + Übergabe
      const draft = await app.inject({ method:'PUT', url:`/work-orders/${workOrder.id}/report/draft`, headers:h(monteurT), payload:{ workDone:'Wartung durchgeführt, Dichtung getauscht, 2 Rohre verbaut', startedAt:'2026-12-17T08:00:00.000Z', endedAt:'2026-12-17T10:30:00.000Z', durationMinutes:150, openIssues:'Keine' } });
      assert.equal(draft.statusCode,200);
      const submit = await app.inject({ method:'POST', url:`/work-orders/${workOrder.id}/report/submit`, headers:h(monteurT), payload:{ workDone:'Wartung durchgeführt, Dichtung getauscht, 2 Rohre verbaut', startedAt:'2026-12-17T08:00:00.000Z', endedAt:'2026-12-17T10:30:00.000Z', durationMinutes:150, openIssues:'Keine', expectedUpdatedAt: draft.json().updatedAt } });
      assert.equal(submit.statusCode,200);
      assert.equal(submit.json().status,'SUBMITTED');

      // 12) Büroprüfung
      const review = await app.inject({ method:'POST', url:`/work-orders/${workOrder.id}/report/review`, headers:h(bueroT), payload:{ decision:'INTERNALLY_REVIEWED', expectedUpdatedAt: submit.json().updatedAt, expectedRevisionNo: 1 } });
      assert.equal(review.statusCode,200);
      assert.equal(review.json().reviewStatus,'INTERNALLY_REVIEWED');

      // 13) Rechnungsentwurf mit Herkunft (BUCHHALTUNG/ADMIN Berechtigung; hier Admin im Test)
      const inv = await app.inject({ method:'POST', url:'/invoice-drafts', headers:h(adminT), payload:{
        customerId: customer.id,
        propertyId: property.id,
        serviceCaseId: serviceCase.id,
        workOrderId: workOrder.id,
        quoteVersionId: version.id,
        title:'Rechnung Wartung (Entwurf)',
        idempotencyKey:'cf3-inv-001',
        lines:[
          { sourceType:'WORK_ORDER', sourceId: workOrder.id, sourceReference:`WO-${workOrder.id.slice(0,8)}`, description:'Wartung Arbeitszeit', quantity:'2.500', unit:'Std', unitPriceCents:9500, taxRatePercent:'19.00' },
          { sourceType:'QUOTE_VERSION', sourceId: version.id, sourceReference:`QV-${version.versionNo}`, description:'Dichtungssatz lt. Angebot', quantity:'1.000', unit:'Stk', unitPriceCents:2500, taxRatePercent:'19.00' },
        ]
      }});
      assert.equal(inv.statusCode,200);
      const invoice = inv.json();
      assert.equal(invoice.status,'DRAFT');
      assert.equal(invoice.issuedAt, null);
      assert.equal(invoice.workOrderId, workOrder.id);
      assert.equal(invoice.serviceCaseId, serviceCase.id);
      assert.equal(invoice.quoteVersionId, version.id);
      assert.equal(invoice.lines.length, 2);
      assert.equal(invoice.lines[0].sourceType,'WORK_ORDER');
      assert.equal(invoice.lines[0].sourceId, workOrder.id);

      // DB proof of provenance / chain consistency
      const dbWo = await prisma.workOrder.findUnique({ where:{ id: workOrder.id }, include:{ serviceCase:true, report:true } });
      assert.equal(dbWo?.serviceCase?.customerId, customer.id);
      assert.equal(dbWo?.serviceCase?.propertyId, property.id);
      assert.equal(dbWo?.serviceCase?.assetId, asset.id);
      assert.equal(dbWo?.assignedUserId, monteur.id);
      assert.equal(dbWo?.report?.status, 'SUBMITTED');
      assert.equal(dbWo?.report?.reviewStatus, 'INTERNALLY_REVIEWED');

      const dbMoves = await prisma.materialMovement.findMany({ where:{ workOrderId: workOrder.id, type:'CONSUMPTION' } });
      assert.equal(dbMoves.length, 1);
      assert.equal(dbMoves[0].materialId, material.id);
      assert.equal(dbMoves[0].quantityMilli, 2000);

      const dbInv = await prisma.invoiceDraft.findUnique({ where:{ id: invoice.id }, include:{ lines:true } });
      assert.equal(dbInv?.workOrderId, workOrder.id);
      assert.equal(dbInv?.quoteVersionId, version.id);
      assert.equal(dbInv?.customerId, customer.id);
      assert.ok(dbInv?.lines.every((l:any)=>l.sourceType && (l.sourceReference || l.sourceId)), 'invoice lines must carry provenance');
    });

    await t.test('payment entry/reversal separate: no allocation to draft, no invented claim', async () => {
      // find customer from previous test via DB (fixture lookup, not business transition)
      const customer = await prisma.customer.findFirst({ where:{ companyName:'Muster GmbH' } });
      assert.ok(customer);

      const pay = await app.inject({ method:'POST', url:'/payment-records', headers:h(adminT), payload:{ customerId: customer!.id, amountCents: 5000, currency:'EUR', receivedAt:'2026-12-17T12:00:00.000Z', method:'BANK_TRANSFER', reference:'CF3-PAY-001', note:'Vorauszahlung ohne Zuordnung', idempotencyKey:'cf3-pay-001' } });
      assert.equal(pay.statusCode,200, JSON.stringify(pay.json()));
      const payment = pay.json();
      assert.equal(payment.status,'RECORDED');
      assert.equal(payment.customerId, customer!.id);

      // No allocation to draft / no invented claim (endpoint blocks: no permissible receivable target)
      const alloc = await app.inject({ method:'POST', url:`/payment-records/${payment.id}/allocations`, headers:h(adminT), payload:{ amountCents:1000, invoiceDraftId:'00000000-0000-0000-0000-000000000000', idempotencyKey:'cf3-alloc-0001' } });
      assert.equal(alloc.statusCode, 409, JSON.stringify(alloc.json()));
      assert.equal(alloc.json().error, 'NO_PERMISSIBLE_ALLOCATION_TARGET');

      // Reversal of unassigned payment is a separate explicit business action
      const rev = await app.inject({ method:'POST', url:`/payment-records/${payment.id}/reverse`, headers:h(adminT), payload:{ reason:'Fehlbuchung', idempotencyKey:'cf3-rev-001' } });
      assert.equal(rev.statusCode,200, JSON.stringify(rev.json()));
      const reversal = rev.json();
      assert.equal(reversal.kind,'REVERSAL');
      assert.equal(reversal.correctsPaymentRecordId, payment.id);

      const dbPayment = await prisma.paymentRecord.findUnique({ where:{ id: payment.id } });
      const dbReversal = await prisma.paymentRecord.findUnique({ where:{ id: reversal.id } });
      assert.equal(dbPayment?.amountCents, 5000); // original unchanged
      assert.equal(dbReversal?.amountCents, -5000);
      // no allocation rows / no invented claim
      const allocCount = await prisma.paymentAllocation.count({});
      assert.equal(allocCount, 0);
    });

    await prisma.$disconnect();
  } finally {
    if (app) await app.close();
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
