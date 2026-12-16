import { z } from 'zod';
import { prisma } from '@maas/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getKillSwitch } from './engine/job-engine.js';
import type { Permission, Role } from '@maas/shared';
type AuthRequest=FastifyRequest & {user?:{sub:string;role:Role;deviceId:string;email:string}};
type Guard=(p:Permission)=>(r:AuthRequest,reply:FastifyReply)=>Promise<unknown>;
const product=z.object({sku:z.string().min(1).max(100),name:z.string().min(1).max(500),priceCents:z.number().int().nonnegative().optional(),availability:z.string().max(100).optional()});
function fail(message:string,statusCode=409):never {throw Object.assign(new Error(message),{statusCode});}
function config() {
  const {MAAS_SUPPLIER_BASE_URL:base,MAAS_SUPPLIER_TOKEN:token,MAAS_SUPPLIER_ID:supplierId}=process.env;
  if(process.env.MAAS_SUPPLIER_ENABLED!=='true'||!base||!token||!z.string().uuid().safeParse(supplierId).success) return null;
  try {const u=new URL(base);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash) return null;
    return {base:u.toString().replace(/\/$/,''),token,supplierId};
  } catch{return null;}
}
async function request(path:string,body?:unknown,key?:string) {
  const c=config();if(!c) fail('SUPPLIER_DISABLED',403);
  const r=await fetch(c.base+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{authorization:'Bearer '+c.token,accept:'application/json',...(body?{'content-type':'application/json','idempotency-key':key!}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok) fail('SUPPLIER_HTTP_ERROR',502);
  const reader=r.body?.getReader();if(!reader) fail('SUPPLIER_EMPTY_RESPONSE',502);
  const chunks:Uint8Array[]=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1_000_000){await reader.cancel();fail('SUPPLIER_RESPONSE_TOO_LARGE',502);}chunks.push(value);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}
export function registerLiveSupplier(app:FastifyInstance,guard:Guard) {
  app.get('/integrations/supplier/live/status',{preHandler:[guard('materials:read')]},async()=>({enabled:!!config(),ordersEnabled:!!config()&&process.env.MAAS_SUPPLIER_ORDER_ENABLED==='true'}));
  app.get('/integrations/supplier/live/search',{preHandler:[guard('materials:read')]},async req=>{
    const {q}=z.object({q:z.string().min(1).max(100)}).parse(req.query);
    const data=z.object({items:z.array(product).max(200)}).parse(await request('/products?query='+encodeURIComponent(q)));
    return {...data,mode:'live'};
  });
  app.post('/integrations/supplier/live/orders/:id/submit',{preHandler:[guard('invoices:approve'),guard('erp:write')]},async (req:AuthRequest)=>{
    if(await getKillSwitch()) fail('AUTOMATION_STOPPED');
    if(!config()||process.env.MAAS_SUPPLIER_ORDER_ENABLED!=='true') fail('SUPPLIER_ORDERS_DISABLED',403);
    const id=z.string().uuid().parse((req.params as any).id);
    const order=await prisma.erpRecord.findFirst({where:{id,kind:'purchases'}});
    if(!order||order.status!=='APPROVED') fail('ORDER_NOT_APPROVED');
    const data=order.data as any;
    if(data.supplierId!==config()!.supplierId) fail('SUPPLIER_MISMATCH',403);
    const items=[];
    for(const l of data.lines??[]) {
      const material=l.materialId?await prisma.material.findUnique({where:{id:l.materialId}}):null;
      if(!material) fail('MATERIAL_REQUIRED',400);
      items.push({sku:material.sku,quantity:l.quantity});
    }
    const claim=await prisma.erpRecord.updateMany({where:{id,status:'APPROVED',version:order.version},data:{status:'SUBMITTING',version:{increment:1}}});
    if(!claim.count) fail('VERSION_CONFLICT');
    try {
      const response=z.object({orderId:z.string().min(1).max(200)}).parse(await request('/orders',{reference:order.number,supplierId:data.supplierId,items},id));
      await prisma.$transaction([
        prisma.erpRecord.update({where:{id},data:{status:'SUBMITTED',data:{...data,externalOrderId:response.orderId},version:{increment:1}}}),
        prisma.auditLog.create({data:{action:'supplier.order.submitted',entity:'erp_record',entityId:id,actorId:req.user!.sub}})
      ]);
      return {orderId:response.orderId};
    } catch {
      await prisma.$transaction([
        prisma.erpRecord.updateMany({where:{id,status:'SUBMITTING'},data:{status:'SUBMISSION_UNKNOWN',version:{increment:1}}}),
        prisma.auditLog.create({data:{action:'supplier.order.unknown',entity:'erp_record',entityId:id,actorId:req.user!.sub}})
      ]);
      fail('ORDER_OUTCOME_UNKNOWN_RECONCILE_WITH_SUPPLIER',502);
    }
  });
  app.post('/integrations/supplier/live/orders/:id/reconcile',{preHandler:[guard('invoices:approve'),guard('erp:write')]},async (req:AuthRequest)=>{
    const id=z.string().uuid().parse((req.params as any).id);
    const body=z.object({outcome:z.enum(['accepted','not_received']),reference:z.string().min(1).max(200),reason:z.string().min(1).max(500)}).parse(req.body);
    return prisma.$transaction(async tx=>{
      const order=await tx.erpRecord.findFirst({where:{id,kind:'purchases',OR:[{status:'SUBMISSION_UNKNOWN'},{status:'SUBMITTING',updatedAt:{lt:new Date(Date.now()-60000)}}]}});
      if(!order) fail('ORDER_NOT_RECONCILABLE');
      const changed=await tx.erpRecord.updateMany({where:{id,version:order.version},data:{status:body.outcome==='accepted'?'SUBMITTED':'APPROVED',data:{...(order.data as object),reconciliation:body},version:{increment:1}}});
      if(!changed.count) fail('VERSION_CONFLICT');
      await tx.auditLog.create({data:{action:'supplier.order.reconciled',entity:'erp_record',entityId:id,actorId:req.user!.sub,meta:body}});
      return {ok:true};
    });
  });
}
