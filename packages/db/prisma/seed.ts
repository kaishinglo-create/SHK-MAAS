import { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';

const prisma = new PrismaClient();

function hashPassword(password: string): string {
  // DEV/TEST ONLY hash (not for production auth hardening). Sprint 2 uses local synthetic data.
  return createHash('sha256').update(`maas:${password}`).digest('hex');
}

async function main() {
  if (process.env.MAAS_ALLOW_DEMO_SEED !== 'true' || process.env.NODE_ENV === 'production') {
    throw new Error('Demo seed disabled. Set MAAS_ALLOW_DEMO_SEED=true only for an isolated test database.');
  }
  const roles = [
    { name: 'GESCHAEFTSFUEHRUNG', description: 'Geschäftsführung' },
    { name: 'BUERO', description: 'Büro/Dispo Assistenz' },
    { name: 'DISPOSITION', description: 'Disposition' },
    { name: 'MONTEUR', description: 'Monteur' },
    { name: 'BUCHHALTUNG', description: 'Buchhaltung' },
    { name: 'ADMIN', description: 'Systemadministration' }
  ];
  for (const r of roles) {
    await prisma.role.upsert({ where: { name: r.name }, update: {}, create: r });
  }
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: 'ADMIN' } });
  const monteurRole = await prisma.role.findUniqueOrThrow({ where: { name: 'MONTEUR' } });

  const admin = await prisma.user.upsert({
    where: { email: 'admin@maas.local' },
    update: {},
    create: { email: 'admin@maas.local', displayName: 'Admin Maas', passwordHash: hashPassword('change-me-on-enroll'), roleId: adminRole.id }
  });
  const monteur = await prisma.user.upsert({
    where: { email: 'monteur@maas.local' },
    update: {},
    create: { email: 'monteur@maas.local', displayName: 'Max Monteur', passwordHash: hashPassword('change-me-on-enroll'), roleId: monteurRole.id }
  });

  await prisma.device.upsert({
    where: { fingerprint: 'dev-device-admin-001' },
    update: {},
    create: { name: 'Büro-PC', deviceType: 'desktop', fingerprint: 'dev-device-admin-001', status: 'ACTIVE', enrolledBy: admin.id }
  });

  const supplier = await prisma.supplier.upsert({ where: { name: 'SHK Großhandel Demo' }, update: {}, create: { name: 'SHK Großhandel Demo', email: 'demo@supplier.local' } });
  const manufacturer = await prisma.manufacturer.upsert({ where: { name: 'Heiztechnik Demo GmbH' }, update: {}, create: { name: 'Heiztechnik Demo GmbH', website: 'https://example.invalid' } });

  const customer = await prisma.customer.create({
    data: { firstName: 'Erika', lastName: 'Muster', email: 'erika.muster@example.invalid', phone: '+49-555-0100', street: 'Musterweg 1', zip: '12345', city: 'Musterstadt' }
  });
  const property = await prisma.property.create({
    data: { customerId: customer.id, name: 'Einfamilienhaus', street: 'Musterweg 1', zip: '12345', city: 'Musterstadt', accessNotes: 'Keller links' }
  });
  const asset = await prisma.asset.create({
    data: { propertyId: property.id, manufacturerId: manufacturer.id, type: 'Gasheizung', model: 'DemoTherm 3000', serialNumber: 'DT-TEST-0001', installationYear: 2019 }
  });
  const serviceCase = await prisma.serviceCase.create({
    data: { customerId: customer.id, propertyId: property.id, assetId: asset.id, title: 'Heizung fällt aus', description: 'Synthetischer Testfall: Heizung startet nicht.', priority: 'HIGH', source: 'PHONE', status: 'OPEN' }
  });
  const workOrder = await prisma.workOrder.create({
    data: { serviceCaseId: serviceCase.id, assignedUserId: monteur.id, status: 'PLANNED', summary: 'Vor-Ort Diagnose' }
  });
  await prisma.appointment.create({
    data: { workOrderId: workOrder.id, startAt: new Date('2026-01-10T08:00:00Z'), endAt: new Date('2026-01-10T09:00:00Z'), status: 'CONFIRMED', notes: 'Synthetischer Termin' }
  });
  await prisma.material.create({ data: { sku: 'MAT-0001', name: 'Dichtungssatz Demo', unit: 'Stk', supplierId: supplier.id, manufacturerId: manufacturer.id, purchasePriceCents: 990, salePriceCents: 1990 } });
  const call = await prisma.callRecord.create({ data: { externalCallId: 'fixture-call-001', direction: 'INBOUND', fromNumber: '+49-555-0100', toNumber: '+49-555-0001', customerId: customer.id, serviceCaseId: serviceCase.id, recordingEnabled: false, transcript: 'Synthetisches Transkript: Heizung funktioniert nicht.' } });
  await prisma.callSummary.create({ data: { callRecordId: call.id, summary: 'Kundin meldet Heizungsstörung. Terminvereinbarung vorgeschlagen.', intent: 'service_request', urgency: 'high', nextAction: 'disposition_review' } });
  await prisma.auditLog.create({ data: { actorId: admin.id, action: 'seed.completed', entity: 'system', meta: { synthetic: true } } });
  console.log('Seed completed (synthetic data).');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(async () => { await prisma.$disconnect(); });

