import { PrismaClient } from '@prisma/client';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
const db=new PrismaClient();
async function main() {
  const email=process.env.MAAS_BOOTSTRAP_EMAIL?.trim();
  const password=process.env.MAAS_BOOTSTRAP_PASSWORD;
  const fingerprint=process.env.MAAS_BOOTSTRAP_DEVICE;
  if(!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length<12 || !fingerprint || fingerprint.length<8)
    throw new Error('Bootstrap benötigt gültige E-Mail, Passwort mit mindestens 12 Zeichen und Gerätekennung mit mindestens 8 Zeichen.');
  const salt=randomBytes(16).toString('hex');
  const hash=pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex');
  await db.$transaction(async tx=>{
    if(await tx.user.count()) throw new Error('Bootstrap nur bei leerer Benutzertabelle erlaubt.');
    const role=await tx.role.upsert({where:{name:'ADMIN'},create:{name:'ADMIN'},update:{}});
    const user=await tx.user.create({data:{email,displayName:'MAAS Administration',passwordHash:'pbkdf2:'+salt+':'+hash,roleId:role.id}});
    await tx.device.create({data:{name:'Bootstrap-Gerät',deviceType:'desktop',fingerprint,status:'ACTIVE',enrolledBy:user.id}});
    await tx.auditLog.create({data:{action:'system.bootstrap',entity:'user',entityId:user.id,actorId:user.id}});
  },{isolationLevel:'Serializable'});
  console.log('Initialer Administrator angelegt.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
