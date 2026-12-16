import test from 'node:test';
import assert from 'node:assert/strict';

test('ERP lifecycle, permissions, inventory and AI quota on isolated PostgreSQL', {skip:!process.env.MAAS_TEST_DATABASE_URL}, async()=>{
  process.env.DATABASE_URL=process.env.MAAS_TEST_DATABASE_URL;
  process.env.MAAS_JWT_SECRET='integration-jwt-secret-01234567890123456789';
  process.env.MAAS_DEVICE_ENROLL_SECRET='integration-device-secret-0123456789';
  const {prisma}=await import('@maas/db');
  const {buildApp,hashPassword}=await import('./app.js');
  const {randomUUID}=await import('node:crypto');
  const key=randomUUID();
  const role=await prisma.role.upsert({where:{name:'ADMIN'},create:{name:'ADMIN'},update:{}});
  const roleM=await prisma.role.upsert({where:{name:'MONTEUR'},create:{name:'MONTEUR'},update:{}});
  const admin=await prisma.user.create({data:{email:key+'@test.invalid',displayName:'Test',passwordHash:hashPassword('test-password-123'),roleId:role.id}});
  const tech=await prisma.user.create({data:{email:'m'+key+'@test.invalid',displayName:'Tech',passwordHash:hashPassword('test-password-123'),roleId:roleM.id}});
  const fp='test-'+key;
  await prisma.device.create({data:{name:'Test',deviceType:'test',fingerprint:fp,status:'ACTIVE'}});
  const app=await buildApp();
  try {
    const login=async(email:string)=>(await app.inject({method:'POST',url:'/auth/login',payload:{email,password:'test-password-123',deviceFingerprint:fp}})).json().token;
    const token=await login(admin.email), mt=await login(tech.email);
    assert.ok(token&&mt);
    const call=async(method:'GET'|'POST',url:string,payload?:any,t=token)=>app.inject({method,url,headers:{authorization:'Bearer '+t},...(payload?{payload}:{})});
    assert.equal((await call('GET','/erp/records/invoices',undefined,mt)).statusCode,403);
    const c=await prisma.customer.create({data:{firstName:'Test',lastName:key}});
    const offer=await call('POST','/erp/records/offers',{title:'Heizung',customerId:c.id,lines:[{description:'Montage',quantity:2,unitCents:10000}]});
    assert.equal(offer.statusCode,200,offer.body);
    let r=offer.json();
    const act=async(kind:string,id:string,action:string,version:number,extra={})=>call('POST','/erp/records/'+kind+'/'+id+'/action',{action,version,...extra});
    let a=await act('offers',r.id,'submit',r.version);assert.equal(a.statusCode,200,a.body);r=a.json().record;
    a=await act('offers',r.id,'approve',r.version);assert.equal(a.statusCode,200,a.body);r=a.json().record;
    a=await act('offers',r.id,'convert',r.version);assert.equal(a.statusCode,200,a.body);assert.equal(a.json().result.kind,'orders');
    assert.equal((await act('offers',r.id,'convert',r.version)).statusCode,409);
    const inv=(await call('POST','/erp/records/invoices',{title:'Rechnung',customerId:c.id,lines:[{description:'Arbeit',quantity:1,unitCents:10000}]})).json();
    let v=(await act('invoices',inv.id,'submit',inv.version)).json().record;
    v=(await act('invoices',v.id,'approve',v.version)).json().record;
    assert.equal((await act('invoices',v.id,'pay',v.version,{amountCents:11901})).statusCode,400);
    assert.equal((await act('invoices',v.id,'pay',v.version,{amountCents:11900})).json().record.status,'PAID');
    const material=await prisma.material.create({data:{sku:key,name:'Rohr',unit:'Stk'}});
    const stock=(await call('POST','/erp/records/stock',{title:'Lager',materialId:material.id,quantity:3,location:key})).json();
    const move=await act('stock',stock.id,'move',stock.version,{delta:-2,reason:'Verbrauch'});
    assert.equal(move.json().record.data.quantity,1);
    assert.equal((await act('stock',stock.id,'move',stock.version,{delta:-2,reason:'Verbrauch'})).statusCode,409);
    const ai=await call('POST','/ai/draft',{module:'offer',prompt:'Test',provider:'fixture'});
    assert.equal(ai.statusCode,200,ai.body);assert.equal(ai.json().requiresHumanReview,true);
  } finally {await app.close();await prisma.$disconnect();}
});
