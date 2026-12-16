import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '@maas/db';
import { signSession } from '@maas/security';
import { buildApp } from './app.js';
test('SHK routes require a session and restrict sensitive kinds',async t=>{
 const app=await buildApp();
 const original=Object.getOwnPropertyDescriptor(prisma,'device');
 Object.defineProperty(prisma,'device',{value:{findUnique:async()=>({id:'device',status:'ACTIVE'})},configurable:true});
 try{
  assert.equal((await app.inject({method:'GET',url:'/shk/catalog'})).statusCode,401);
  const token=await signSession({sub:'worker',role:'MONTEUR',deviceId:'device',email:'w@example.test'},process.env.MAAS_JWT_SECRET||'change-me-local-jwt-secret-min-32-chars');
  const headers={authorization:'Bearer '+token};
  const catalog=await app.inject({method:'GET',url:'/shk/catalog',headers});
  assert.equal(catalog.statusCode,200);assert.equal(catalog.json().kinds.INVOICE,undefined);
  assert.equal((await app.inject({method:'POST',url:'/shk/records',headers,payload:{kind:'INVOICE',payload:{}}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/shk/calculate',headers,payload:{id:'missing',values:{}}})).statusCode,400);
  assert.equal((await app.inject({method:'POST',url:'/shk/records/x/transition',headers,payload:{revision:1,action:'APPROVE'}})).statusCode,403);
 }finally{if(original)Object.defineProperty(prisma,'device',original);else Reflect.deleteProperty(prisma,'device');await app.close();}
});
