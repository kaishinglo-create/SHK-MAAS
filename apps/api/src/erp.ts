import { z } from 'zod';
import { prisma, Prisma } from '@maas/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import { invoiceSnapshot } from './einvoice.js';
import { postLedger, reverseLedger } from './ledger.js';
import { hasPermission, type Permission, type Role } from '@maas/shared';

type AuthRequest = FastifyRequest & { user?: { sub: string; role: Role; deviceId:string; email:string } };
type Guard = (permission: Permission) => (req: AuthRequest, reply: FastifyReply) => Promise<unknown>;
const text = z.string().trim().min(1).max(500);
const id = z.string().uuid();
const cents = z.number().int().min(0).max(100_000_000);
const quantity = z.number().int().min(1).max(1_000_000);
const date = z.string().datetime();
const line = z.object({ description: text, quantity, unitCents: cents, materialId: id.optional() }).strict();
const commercial = z.object({ title: text, customerId: id, vatPercent:z.number().int().min(0).max(100).default(19), serviceDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), buyerReference:z.string().min(1).max(200).optional(), dueDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), lines: z.array(line).min(1).max(200), note: z.string().max(4000).optional() }).strict();
const schemas = {
  offers: commercial,
  orders: commercial,
  invoices: commercial,
  purchases: z.object({ title: text, supplierId: id, lines: z.array(line).min(1).max(200) }).strict(),
  stock: z.object({ title: text, materialId: id, quantity: z.number().int().min(0).max(1_000_000), location: text }).strict(),
  maintenance: z.object({ title: text, assetId: id, dueAt: date, intervalDays: z.number().int().min(1).max(3650) }).strict(),
  time: z.object({ title: text, workOrderId: id, minutes: z.number().int().min(1).max(1440), date }).strict(),
  reports: z.object({ title: text, workOrderId: id, note: z.string().min(1).max(12000) }).strict(),
  tasks: z.object({ title: text, dueAt: date, note: z.string().max(4000).optional() }).strict(),
  documents: z.object({ title: text, reference: text, note: z.string().max(12000).optional() }).strict(),
  rates: z.object({ title: text, unit: text, unitCents: cents }).strict()
};
type Kind = keyof typeof schemas;
const kinds = Object.keys(schemas) as Kind[];
const prefixes: Record<Kind,string> = { offers:'AN', orders:'AU', invoices:'RE', purchases:'BE', stock:'LA', maintenance:'WA', time:'ZE', reports:'BE-R', tasks:'AF', documents:'DO', rates:'PR' };
const labels: Record<Kind,string> = { offers:'Angebote', orders:'Aufträge', invoices:'Rechnungen', purchases:'Bestellungen', stock:'Lagerplätze', maintenance:'Wartungspläne', time:'Zeiten', reports:'Montageberichte', tasks:'Aufgaben', documents:'Dokumentnachweise', rates:'Preislisten' };
const fields: Record<Kind,string[]> = {
  offers:['title','customerId','lines','note'], orders:['title','customerId','lines','note'], invoices:['title','customerId','lines','note'],
  purchases:['title','supplierId','lines'], stock:['title','materialId','quantity','location'],
  maintenance:['title','assetId','dueAt','intervalDays'], time:['title','workOrderId','minutes','date'],
  reports:['title','workOrderId','note'], tasks:['title','dueAt','note'], documents:['title','reference','note'], rates:['title','unit','unitCents']
};
function access(kind:Kind, role:Role, write=false) {
  const permission:Permission = kind==='invoices' ? (write?'invoices:write':'invoices:read') : ['stock','purchases','rates'].includes(kind) ? (write?'erp:write':'materials:read') : (write?'erp:write':'erp:read');
  if (!hasPermission(role,permission)) fail('FORBIDDEN',403);
}
function fail(message: string, statusCode = 409): never { throw Object.assign(new Error(message), { statusCode }); }
function kindOf(value: string): Kind { if (!kinds.includes(value as Kind)) fail('UNKNOWN_KIND',404); return value as Kind; }
function json(value: unknown): Prisma.InputJsonValue { return value as Prisma.InputJsonValue; }
function total(data: any): number { return (data.lines ?? []).reduce((n: number,l: any) => n + l.quantity * l.unitCents, 0); }
function gross(data:any):number { return Math.round(total(data)*(100+(data.vatPercent??0))/100); }
async function references(tx: Prisma.TransactionClient, data: any) {
  const checks: [string, string | undefined, (id: string) => Promise<unknown>][] = [
    ['CUSTOMER',data.customerId, x=>tx.customer.findUnique({where:{id:x}})],
    ['SUPPLIER',data.supplierId, x=>tx.supplier.findUnique({where:{id:x}})],
    ['MATERIAL',data.materialId, x=>tx.material.findUnique({where:{id:x}})],
    ['ASSET',data.assetId, x=>tx.asset.findUnique({where:{id:x}})],
    ['WORK_ORDER',data.workOrderId, x=>tx.workOrder.findUnique({where:{id:x}})]
  ];
  for (const [name, value, find] of checks) if (value && !await find(value)) fail(name+'_NOT_FOUND',400);
  for (const l of data.lines ?? []) if (l.materialId && !await tx.material.findUnique({where:{id:l.materialId}})) fail('MATERIAL_NOT_FOUND',400);
  if (total(data) > 100_000_000_00) fail('TOTAL_TOO_LARGE',400);
}
async function number(tx: Prisma.TransactionClient, kind: Kind) {
  const year = new Date().getUTCFullYear();
  const seq = await tx.erpSequence.upsert({where:{key:prefixes[kind]+'-'+year},create:{key:prefixes[kind]+'-'+year,value:1},update:{value:{increment:1}}});
  return prefixes[kind]+'-'+year+'-'+String(seq.value).padStart(6,'0');
}
async function log(tx: Prisma.TransactionClient, action: string, recordId: string, actorId: string, kind: Kind) {
  await tx.auditLog.create({data:{action:'erp.'+action,entity:'erp_record',entityId:recordId,actorId,meta:{kind}}});
}
async function create(tx: Prisma.TransactionClient, kind: Kind, data: any, actor: string) {
  await references(tx,data);
  const rec = await tx.erpRecord.create({data:{kind,status:['stock','maintenance','tasks','rates','documents'].includes(kind)?'ACTIVE':'DRAFT',number:await number(tx,kind),data:json(data),createdBy:actor}});
  await log(tx,'created',rec.id,actor,kind);
  return rec;
}
export function registerErp(app: FastifyInstance, guard: Guard) {
  app.post('/field/orders/:id/report',{preHandler:[guard('workorders:read')]},async (req:AuthRequest)=>{
    const body=z.object({clientId:id,note:z.string().min(1).max(12000),minutes:z.number().int().min(1).max(1440)}).parse(req.body);
    const orderId=id.parse((req.params as any).id), actor=req.user!.sub;
    const hash=createHash('sha256').update(JSON.stringify([orderId,body.note,body.minutes])).digest('hex');
    async function receipt() {
      const r=await prisma.syncReceipt.findUnique({where:{userId_clientId:{userId:actor,clientId:body.clientId}}});
      if(!r)return null;
      if(r.hash!==hash) fail('IDEMPOTENCY_CONFLICT');
      return r.result;
    }
    const previous=await receipt();if(previous)return previous;
    try {
      return await prisma.$transaction(async tx=>{
        const order=await tx.workOrder.findUnique({where:{id:orderId}});
        if(!order || order.assignedUserId!==actor) fail('FORBIDDEN',403);
        if(order.status==='CANCELLED') fail('ORDER_CANCELLED');
        const report=await create(tx,'reports',{title:'Montagebericht',workOrderId:order.id,note:body.note},actor);
        const time=await create(tx,'time',{title:'Arbeitszeit',workOrderId:order.id,minutes:body.minutes,date:new Date().toISOString()},actor);
        const result={reportId:report.id,timeId:time.id};
        await tx.syncReceipt.create({data:{userId:actor,clientId:body.clientId,hash,result}});
        return result;
      });
    } catch(e) {const r=await receipt();if(r)return r;throw e;}
  });
  app.get('/erp/catalog',{preHandler:[guard('erp:read')]}, async()=>({items:kinds.map(kind=>({kind,label:labels[kind],fields:fields[kind]}))}));
  app.get('/erp/records/:kind',{preHandler:[guard('erp:read')]},async (req:AuthRequest)=>{
    const kind=kindOf((req.params as any).kind);
    access(kind,req.user!.role);
    const q=z.object({offset:z.coerce.number().int().min(0).default(0),limit:z.coerce.number().int().min(1).max(200).default(100)}).parse(req.query);
    const [items,count]=await Promise.all([prisma.erpRecord.findMany({where:{kind},orderBy:{createdAt:'desc'},skip:q.offset,take:q.limit}),prisma.erpRecord.count({where:{kind}})]);
    return {items,count};
  });
  app.post('/erp/records/:kind',{preHandler:[guard('erp:write')]},async (req:AuthRequest)=>{
    const kind=kindOf((req.params as any).kind);
    access(kind,req.user!.role,true);
    const data=schemas[kind].parse(req.body);
    return prisma.$transaction(tx=>create(tx,kind,data,req.user!.sub));
  });
  app.post('/erp/records/:kind/:id/edit',{preHandler:[guard('erp:write')]},async (req:AuthRequest)=>{
    const kind=kindOf((req.params as any).kind);
    access(kind,req.user!.role,true);
    const body=z.object({version:quantity,data:z.unknown()}).parse(req.body);
    const data=schemas[kind].parse(body.data);
    return prisma.$transaction(async tx=>{
      const rec=await tx.erpRecord.findFirst({where:{id:id.parse((req.params as any).id),kind}});
      if (!rec) fail('NOT_FOUND',404);
      if (!['DRAFT','ACTIVE'].includes(rec.status) || kind==='stock') fail('RECORD_LOCKED');
      await references(tx,data);
      const changed=await tx.erpRecord.updateMany({where:{id:rec.id,version:body.version,status:rec.status},data:{data:json(data),version:{increment:1}}});
      if (!changed.count) fail('VERSION_CONFLICT');
      await log(tx,'edited',rec.id,req.user!.sub,kind);
      return tx.erpRecord.findUniqueOrThrow({where:{id:rec.id}});
    });
  });
  app.post('/erp/records/:kind/:id/action',{preHandler:[guard('erp:write')]},async (req:AuthRequest)=>{
    const kind=kindOf((req.params as any).kind);
    access(kind,req.user!.role,true);
    const body=z.object({action:z.enum(['submit','approve','reject','convert','post','pay','reverse_payment','reverse','receive','move','complete','cancel','due']),version:quantity,amountCents:cents.optional(),delta:z.number().int().min(-1_000_000).max(1_000_000).optional(),reason:z.string().min(1).max(500).optional()}).parse(req.body);
    if (['approve','reject','receive','post','reverse','reverse_payment'].includes(body.action)) {
      if (!hasPermission(req.user!.role,'erp:approve')) fail('FORBIDDEN',403);
    }
    return prisma.$transaction(async tx=>{
      const rec=await tx.erpRecord.findFirst({where:{id:id.parse((req.params as any).id),kind}});
      if (!rec) fail('NOT_FOUND',404);
      if (rec.version!==body.version) fail('VERSION_CONFLICT');
      const data=rec.data as any;
      let status=rec.status;
      let result: unknown;
      const actor=req.user!.sub;
      if (body.action==='submit' && status==='DRAFT' && ['offers','orders','invoices','purchases','time','reports'].includes(kind)) status='PENDING';
      else if (body.action==='approve' && status==='PENDING') { if(kind==='invoices' && gross(data)<=0) fail('EMPTY_INVOICE',400); status='APPROVED'; }
      else if (body.action==='reject' && status==='PENDING' && body.reason) status='DRAFT';
      else if (body.action==='convert' && status==='APPROVED' && ['offers','orders'].includes(kind)) {
        const target=kind==='offers'?'orders':'invoices';
        access(target,req.user!.role,true);
        result=await create(tx,target,commercial.parse(data),actor);
        status='CONVERTED';
      } else if (body.action==='post' && kind==='invoices' && status==='APPROVED') {
        if(!hasPermission(req.user!.role,'invoices:approve')) fail('FORBIDDEN',403);
        data.invoiceSnapshot=await invoiceSnapshot(tx,data,rec.number!);
        const net=total(data), amount=gross(data), tax=amount-net;
        result=await postLedger(tx,'invoice:'+rec.id,'Rechnung '+rec.number,actor,[
          {account:'AR',cents:amount},{account:'REVENUE',cents:-net},
          ...(tax?[{account:'VAT_OUTPUT' as const,cents:-tax}]:[])
        ]);
        status='POSTED';
      } else if (body.action==='reverse' && kind==='invoices' && status==='POSTED' && body.reason) {
        if(!hasPermission(req.user!.role,'invoices:approve')) fail('FORBIDDEN',403);
        result=await reverseLedger(tx,'invoice:'+rec.id,actor,body.reason);
        status='CANCELLED';
      } else if (body.action==='reverse_payment' && kind==='invoices' && ['PART_PAID','PAID'].includes(status) && body.reason) {
        if(!hasPermission(req.user!.role,'invoices:approve')) fail('FORBIDDEN',403);
        const last=(data.payments??[]).at(-1);
        if(!last?.sourceKey) fail('PAYMENT_NOT_REVERSIBLE');
        result=await reverseLedger(tx,last.sourceKey,actor,body.reason);
        data.payments.pop();data.paidCents-=last.amountCents;
        status=data.paidCents?'PART_PAID':'POSTED';
      } else if (body.action==='pay' && kind==='invoices' && ['POSTED','PART_PAID'].includes(status) && body.amountCents && body.amountCents>0) {
        const paid=(data.paidCents??0)+body.amountCents;
        if (paid>gross(data)) fail('PAYMENT_EXCEEDS_BALANCE',400);
        const sourceKey='payment:'+rec.id+':'+rec.version;
        result=await postLedger(tx,sourceKey,'Zahlung '+rec.number,actor,[{account:'BANK',cents:body.amountCents},{account:'AR',cents:-body.amountCents}]);
        data.paidCents=paid;
        data.payments=[...(data.payments??[]),{sourceKey,amountCents:body.amountCents,at:new Date().toISOString(),actor}];
        status=paid===gross(data)?'PAID':'PART_PAID';
      } else if (body.action==='receive' && kind==='purchases' && ['APPROVED','SUBMITTED'].includes(status)) {
        for (const l of data.lines) {
          if (!l.materialId) fail('MATERIAL_REQUIRED_FOR_RECEIPT',400);
          const stock=await tx.erpRecord.findMany({where:{kind:'stock',status:'ACTIVE'}});
          const matches=stock.filter(s=>(s.data as any).materialId===l.materialId);
          if (matches.length!==1) fail('UNIQUE_STOCK_LOCATION_REQUIRED');
          const s=matches[0], sd=s.data as any;
          if (sd.quantity+l.quantity>1_000_000) fail('STOCK_LIMIT');
          const updated=await tx.erpRecord.updateMany({where:{id:s.id,version:s.version},data:{data:json({...sd,quantity:sd.quantity+l.quantity}),version:{increment:1}}});
          if (!updated.count) fail('VERSION_CONFLICT');
          await log(tx,'stock.received',s.id,actor,'stock');
        }
        status='RECEIVED';
      } else if (body.action==='move' && kind==='stock' && status==='ACTIVE' && body.delta && body.reason) {
        const next=data.quantity+body.delta;
        if (next<0 || next>1_000_000) fail('INVALID_STOCK',400);
        data.quantity=next;
        await tx.auditLog.create({data:{action:'erp.stock.movement',entity:'erp_record',entityId:rec.id,actorId:actor,meta:{delta:body.delta,reason:body.reason}}});
      } else if (body.action==='due' && kind==='maintenance' && status==='ACTIVE') {
        if (new Date(data.dueAt).getTime()>Date.now()) fail('MAINTENANCE_NOT_DUE');
        result=await create(tx,'tasks',{title:data.title,dueAt:data.dueAt,note:'Wartungsplan '+rec.number},actor);
        data.dueAt=new Date(new Date(data.dueAt).getTime()+data.intervalDays*86400000).toISOString();
      } else if (body.action==='complete' && ((kind==='tasks' && status==='ACTIVE') || (['time','reports'].includes(kind) && status==='APPROVED'))) status='DONE';
      else if (body.action==='cancel' && ['DRAFT','ACTIVE','PENDING'].includes(status) && kind!=='stock') status='CANCELLED';
      else fail('INVALID_TRANSITION');
      const changed=await tx.erpRecord.updateMany({where:{id:rec.id,version:body.version,status:rec.status},data:{status,data:json(data),version:{increment:1}}});
      if (!changed.count) fail('VERSION_CONFLICT');
      await log(tx,body.action,rec.id,actor,kind);
      return {record:await tx.erpRecord.findUniqueOrThrow({where:{id:rec.id}}),result};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  });
}
