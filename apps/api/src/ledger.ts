import { z } from 'zod';
import { prisma, Prisma } from '@maas/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Permission, Role } from '@maas/shared';
type AuthRequest=FastifyRequest & {user?:{sub:string;role:Role;deviceId:string;email:string}};
type Guard=(p:Permission)=>(r:AuthRequest,reply:FastifyReply)=>Promise<unknown>;
const accounts=['BANK','AR','REVENUE','VAT_OUTPUT','EXPENSE','AP','VAT_INPUT','EQUITY'] as const;
type Line={account:typeof accounts[number];cents:number};
function fail(message:string,statusCode=409):never {throw Object.assign(new Error(message),{statusCode});}
export async function postLedger(tx:Prisma.TransactionClient,sourceKey:string,memo:string,actorId:string,lines:Line[],date=new Date()) {
  if(lines.length<2 || lines.some(l=>!Number.isSafeInteger(l.cents)||!l.cents||Math.abs(l.cents)>2_000_000_000) || lines.reduce((s,l)=>s+l.cents,0)!==0) fail('UNBALANCED_ENTRY',400);
  const period=date.toISOString().slice(0,7);
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(786421)::text AS lock`;
  if(await tx.ledgerPeriod.findUnique({where:{period}})) fail('PERIOD_CLOSED');
  const existing=await tx.ledgerEntry.findUnique({where:{sourceKey},select:{id:true}});
  if(existing) fail('ALREADY_POSTED');
  const entry=await tx.ledgerEntry.create({data:{sourceKey,memo,actorId,bookedAt:date,period,lines:{create:lines}},select:{id:true,sourceKey:true,period:true}});
  await tx.auditLog.create({data:{action:'ledger.posted',entity:'ledger_entry',entityId:entry.id,actorId,meta:{sourceKey}}});
  return entry;
}
export async function reverseLedger(tx:Prisma.TransactionClient,sourceKey:string,actor:string,reason:string) {
  const entry=await tx.ledgerEntry.findUnique({where:{sourceKey},include:{lines:true}});
  if(!entry) fail('ENTRY_NOT_FOUND',404);
  return postLedger(tx,'reverse:'+sourceKey,reason,actor,entry.lines.map(l=>({account:l.account as Line['account'],cents:-l.cents})));
}
export function registerLedger(app:FastifyInstance,guard:Guard) {
  app.get('/ledger/journal',{preHandler:[guard('invoices:approve')]},async req=>{
    const q=z.object({period:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional()}).parse(req.query);
    const entries=await prisma.ledgerEntry.findMany({where:q.period?{period:q.period}:{},select:{id:true,sourceKey:true,bookedAt:true,period:true,memo:true,actorId:true,lines:true},orderBy:{bookedAt:'desc'},take:1000});
    return {entries,accounts,limit:1000};
  });
  app.post('/ledger/periods/close',{preHandler:[guard('invoices:approve')]},async (req:AuthRequest)=>{
    const {period}=z.object({period:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)}).parse(req.body);
    if(period>new Date().toISOString().slice(0,7)) fail('FUTURE_PERIOD',400);
    return prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(786421)::text AS lock`;
      if(await tx.ledgerPeriod.findUnique({where:{period}})) fail('PERIOD_CLOSED');
      const closed=await tx.ledgerPeriod.create({data:{period,closedAt:new Date(),closedBy:req.user!.sub}});
      await tx.auditLog.create({data:{action:'ledger.period.closed',entity:'ledger_period',entityId:period,actorId:req.user!.sub}});
      return closed;
    });
  });
  app.post('/ledger/manual',{preHandler:[guard('invoices:approve')]},async (req:AuthRequest)=>{
    const body=z.object({requestId:z.string().uuid(),memo:z.string().min(1).max(500),lines:z.array(z.object({account:z.enum(accounts),cents:z.number().int().min(-2_000_000_000).max(2_000_000_000)})).min(2).max(100)}).parse(req.body);
    return prisma.$transaction(tx=>postLedger(tx,'manual:'+body.requestId,body.memo,req.user!.sub,body.lines));
  });
  app.post('/ledger/manual/:id/reverse',{preHandler:[guard('invoices:approve')]},async (req:AuthRequest)=>{
    const key=z.string().uuid().parse((req.params as any).id);
    const {reason}=z.object({reason:z.string().min(1).max(500)}).parse(req.body);
    return prisma.$transaction(tx=>reverseLedger(tx,'manual:'+key,req.user!.sub,reason));
  });
}
