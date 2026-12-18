import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../../shared/src/password.js';

const prisma = new PrismaClient();

const SEED_IDS = {
  adminUser: '00000000-0000-4000-8000-000000000001',
  monteurUser: '00000000-0000-4000-8000-000000000002',
  adminDevice: '00000000-0000-4000-8000-000000000010',
  supplier: '00000000-0000-4000-8000-000000000020',
  manufacturer: '00000000-0000-4000-8000-000000000021',
  customer: '00000000-0000-4000-8000-000000000100',
  property: '00000000-0000-4000-8000-000000000101',
  asset: '00000000-0000-4000-8000-000000000102',
  serviceCase: '00000000-0000-4000-8000-000000000103',
  workOrder: '00000000-0000-4000-8000-000000000104',
  appointment: '00000000-0000-4000-8000-000000000105',
  material: '00000000-0000-4000-8000-000000000106',
  callRecord: '00000000-0000-4000-8000-000000000107',
  auditLog: '00000000-0000-4000-8000-000000000108'
} as const;

function requireSeedPassword(): string {
  const value = process.env.MAAS_SEED_INITIAL_PASSWORD;
  if (!value || value.trim().length === 0) {
    throw new Error('MAAS_SEED_INITIAL_PASSWORD ist nicht gesetzt. Seed benötigt eine explizite lokale Eingabe (kein eingebautes Passwort).');
  }
  return value;
}

async function main() {
  const seedPassword = requireSeedPassword();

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

  // Existing users are not overwritten (update:{}), so passwords are not reset unprompted.
  // Each new user gets an individually salted hash (hashPassword generates a random salt).
  const admin = await prisma.user.upsert({
    where: { email: 'admin@maas.local' },
    update: {},
    create: { id: SEED_IDS.adminUser, email: 'admin@maas.local', displayName: 'Admin Maas', passwordHash: hashPassword(seedPassword), roleId: adminRole.id }
  });
  const monteur = await prisma.user.upsert({
    where: { email: 'monteur@maas.local' },
    update: {},
    create: { id: SEED_IDS.monteurUser, email: 'monteur@maas.local', displayName: 'Max Monteur', passwordHash: hashPassword(seedPassword), roleId: monteurRole.id }
  });

  await prisma.device.upsert({
    where: { fingerprint: 'dev-device-admin-001' },
    update: {},
    create: { id: SEED_IDS.adminDevice, name: 'Büro-PC', deviceType: 'desktop', fingerprint: 'dev-device-admin-001', status: 'ACTIVE', enrolledBy: admin.id }
  });

  const supplier = await prisma.supplier.upsert({ where: { name: 'SHK Großhandel Demo' }, update: {}, create: { id: SEED_IDS.supplier, name: 'SHK Großhandel Demo', email: 'demo@supplier.local' } });
  const manufacturer = await prisma.manufacturer.upsert({ where: { name: 'Heiztechnik Demo GmbH' }, update: {}, create: { id: SEED_IDS.manufacturer, name: 'Heiztechnik Demo GmbH', website: 'https://example.invalid' } });

  // Business demo records use stable IDs and non-destructive upserts (no overwrite/reset on rerun).
  const customer = await prisma.customer.upsert({
    where: { id: SEED_IDS.customer },
    update: {},
    create: { id: SEED_IDS.customer, firstName: 'Erika', lastName: 'Muster', email: 'erika.muster@example.invalid', phone: '+49-555-0100', street: 'Musterweg 1', zip: '12345', city: 'Musterstadt' }
  });
  const property = await prisma.property.upsert({
    where: { id: SEED_IDS.property },
    update: {},
    create: { id: SEED_IDS.property, customerId: customer.id, name: 'Einfamilienhaus', street: 'Musterweg 1', zip: '12345', city: 'Musterstadt', accessNotes: 'Keller links' }
  });
  const asset = await prisma.asset.upsert({
    where: { id: SEED_IDS.asset },
    update: {},
    create: { id: SEED_IDS.asset, propertyId: property.id, manufacturerId: manufacturer.id, type: 'Gasheizung', model: 'DemoTherm 3000', serialNumber: 'DT-TEST-0001', installationYear: 2019 }
  });
  const serviceCase = await prisma.serviceCase.upsert({
    where: { id: SEED_IDS.serviceCase },
    update: {},
    create: { id: SEED_IDS.serviceCase, customerId: customer.id, propertyId: property.id, assetId: asset.id, title: 'Heizung fällt aus', description: 'Synthetischer Testfall: Heizung startet nicht.', priority: 'HIGH', source: 'PHONE', status: 'OPEN' }
  });
  const workOrder = await prisma.workOrder.upsert({
    where: { id: SEED_IDS.workOrder },
    update: {},
    create: { id: SEED_IDS.workOrder, serviceCaseId: serviceCase.id, assignedUserId: monteur.id, status: 'PLANNED', summary: 'Vor-Ort Diagnose' }
  });
  await prisma.appointment.upsert({
    where: { id: SEED_IDS.appointment },
    update: {},
    create: { id: SEED_IDS.appointment, workOrderId: workOrder.id, startAt: new Date('2026-01-10T08:00:00Z'), endAt: new Date('2026-01-10T09:00:00Z'), status: 'CONFIRMED', notes: 'Synthetischer Termin' }
  });
  await prisma.material.upsert({
    where: { sku: 'MAT-0001' },
    update: {},
    create: { id: SEED_IDS.material, sku: 'MAT-0001', name: 'Dichtungssatz Demo', unit: 'Stk', supplierId: supplier.id, manufacturerId: manufacturer.id, purchasePriceCents: 990, salePriceCents: 1990 }
  });
  const call = await prisma.callRecord.upsert({
    where: { id: SEED_IDS.callRecord },
    update: {},
    create: { id: SEED_IDS.callRecord, externalCallId: 'fixture-call-001', direction: 'INBOUND', fromNumber: '+49-555-0100', toNumber: '+49-555-0001', customerId: customer.id, serviceCaseId: serviceCase.id, recordingEnabled: false, transcript: 'Synthetisches Transkript: Heizung funktioniert nicht.' }
  });
  await prisma.callSummary.upsert({
    where: { callRecordId: call.id },
    update: {},
    create: { callRecordId: call.id, summary: 'Kundin meldet Heizungsstörung. Terminvereinbarung vorgeschlagen.', intent: 'service_request', urgency: 'high', nextAction: 'disposition_review' }
  });
  await prisma.auditLog.upsert({
    where: { id: SEED_IDS.auditLog },
    update: {},
    create: { id: SEED_IDS.auditLog, actorId: admin.id, action: 'seed.completed', entity: 'system', meta: { synthetic: true } }
  });

  console.log('Seed completed (synthetic data).');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(async () => { await prisma.$disconnect(); });
