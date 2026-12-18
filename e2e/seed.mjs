import { prisma } from '../packages/db/src/index.ts';
import { hashPassword } from '../packages/shared/src/index.ts';

async function main() {
  // Fixture prep (explicit): roles/users/devices/master data for browser acceptance.
  const [adminRole, bueroRole, monteurRole] = await Promise.all([
    prisma.role.create({ data: { name: 'ADMIN', description: 'admin' } }),
    prisma.role.create({ data: { name: 'BUERO', description: 'buero' } }),
    prisma.role.create({ data: { name: 'MONTEUR', description: 'monteur' } }),
  ]);
  const pw = hashPassword('Testpass123!');
  const [admin, buero, monteur] = await Promise.all([
    prisma.user.create({ data: { email:'admin@maas.local', displayName:'Admin Büro', passwordHash: pw, roleId: adminRole.id } }),
    prisma.user.create({ data: { email:'buero@maas.local', displayName:'Bürokraft', passwordHash: pw, roleId: bueroRole.id } }),
    prisma.user.create({ data: { email:'monteur@maas.local', displayName:'Max Monteur', passwordHash: pw, roleId: monteurRole.id } }),
  ]);
  // active devices (fixture prep)
  await prisma.device.createMany({ data: [
    { name:'Büro-PC', deviceType:'desktop', fingerprint:'fp-buero-e2e-001', status:'ACTIVE' },
    { name:'Monteur-Handy', deviceType:'mobile', fingerprint:'fp-monteur-e2e-001', status:'ACTIVE' },
    { name:'Admin-PC', deviceType:'desktop', fingerprint:'fp-admin-e2e-001', status:'ACTIVE' },
  ]});

  // Fixture master data: supplier + material + stock
  const supplier = await prisma.supplier.create({ data: { name: 'Großhandel Test GmbH' } });
  const material = await prisma.material.create({ data: { sku:'MAT-E2E-001', name:'Kupferrohr 15mm', unit:'Stk', supplierId: supplier.id, purchasePriceCents: 1299, salePriceCents: 1999 } });
  // Initial stock access as fixture prep (not business transition under test)
  await prisma.materialStock.create({ data: { materialId: material.id, physicalQtyMilli: 10000, reservedQtyMilli: 0 } });
  await prisma.materialMovement.create({ data: { materialId: material.id, type:'ACCESS', quantityMilli:10000, unit:'Stk', unitCostCents:1299, totalCostCents:12990, note:'Fixture initial stock', createdById: admin.id, idempotencyKey:'fixture-access-0001' } });

  // 101 customers so "outside first 100" selection is possible (fixture prep)
  for (let i=1; i<=101; i++) {
    await prisma.customer.create({ data: { firstName:`Kunde${String(i).padStart(3,'0')}`, lastName:'Test', companyName: i===101 ? 'Zzz Letzter Kunde GmbH' : null, email:`kunde${String(i).padStart(3,'0')}@example.test` } });
  }

  console.log(JSON.stringify({ ok:true, adminId:admin.id, bueroId:buero.id, monteurId:monteur.id, materialId: material.id }));
  await prisma.$disconnect();
}
main().catch(async (e)=>{ console.error(e); try { await prisma.$disconnect(); } catch {} process.exit(1); });
