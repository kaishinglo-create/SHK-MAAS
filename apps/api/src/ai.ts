import { z } from 'zod';
import { prisma, Prisma } from '@maas/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getKillSwitch } from './engine/job-engine.js';
import type { Permission, Role } from '@maas/shared';
type AuthRequest = FastifyRequest & { user?: { sub:string; role:Role; deviceId:string; email:string } };
type Guard = (permission: Permission) => (req:AuthRequest, reply:FastifyReply)=>Promise<unknown>;
function fail(message:string,statusCode:number):never { throw Object.assign(new Error(message),{statusCode}); }
const defaultLimit=100_000;
export function registerAi(app:FastifyInstance,guard:Guard) {
  app.get('/ai/status',{preHandler:[guard('ai:use')]},async (req:AuthRequest)=>{
    const month=new Date().toISOString().slice(0,7);
    const [budget,usage]=await Promise.all([
      prisma.aiBudget.findUnique({where:{key:'monthly'}}),
      prisma.aiUsage.aggregate({where:{month},_sum:{reserved:true}})
    ]);
    return {localEnabled:process.env.MAAS_ENABLE_LOCAL_AI==='true' && !!process.env.MAAS_OLLAMA_MODEL,fixture:true,month,limit:budget?.limit??defaultLimit,used:usage._sum.reserved??0};
  });
  app.post('/ai/budget',{preHandler:[guard('ai:manage')]},async (req:AuthRequest)=>{
    const body=z.object({limit:z.number().int().min(0).max(10_000_000)}).parse(req.body);
    return prisma.$transaction(async tx=>{
      const budget=await tx.aiBudget.upsert({where:{key:'monthly'},create:{key:'monthly',limit:body.limit},update:{limit:body.limit}});
      await tx.auditLog.create({data:{action:'ai.budget.changed',entity:'ai_budget',actorId:req.user!.sub,meta:{limit:body.limit}}});
      return budget;
    });
  });
  app.post('/ai/draft',{preHandler:[guard('ai:use')]},async (req:AuthRequest)=>{
    const body=z.object({module:z.enum(['service','phone','offer','report']),prompt:z.string().min(1).max(8000),provider:z.enum(['fixture','local']).default('fixture')}).parse(req.body);
    if(await getKillSwitch()) fail('AUTOMATION_STOPPED',409);
    if(body.provider==='local' && !(process.env.MAAS_ENABLE_LOCAL_AI==='true' && process.env.MAAS_OLLAMA_MODEL)) fail('LOCAL_AI_DISABLED',403);
    const month=new Date().toISOString().slice(0,7);
    // Conservative local quota units are UTF-8 input bytes plus the output allowance.
    const reserved=Buffer.byteLength(body.prompt,'utf8')+1024;
    let usage;
    try {
      usage=await prisma.$transaction(async tx=>{
        const budget=await tx.aiBudget.findUnique({where:{key:'monthly'}});
        const sum=await tx.aiUsage.aggregate({where:{month},_sum:{reserved:true}});
        if((sum._sum.reserved??0)+reserved>(budget?.limit??defaultLimit)) fail('AI_BUDGET_EXCEEDED',429);
        return tx.aiUsage.create({data:{userId:req.user!.sub,month,module:body.module,reserved,status:'RESERVED'}});
      },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    } catch (e) {
      if(e instanceof Prisma.PrismaClientKnownRequestError && e.code==='P2034') fail('AI_BUDGET_BUSY',409);
      throw e;
    }
    try {
      let draft:string;
      if(body.provider==='fixture') {
        draft='Entwurf · '+body.module+'\n'+body.prompt;
      } else {
        const response=await fetch('http://127.0.0.1:11434/api/generate',{
          method:'POST',redirect:'error',headers:{'content-type':'application/json'},
          body:JSON.stringify({model:process.env.MAAS_OLLAMA_MODEL,prompt:'Erstelle einen fachlichen Entwurf zur menschlichen Prüfung. Führe keine Aktionen aus.\\n'+body.prompt,stream:false,options:{num_predict:256}}),
          signal:AbortSignal.timeout(30000)
        });
        if(!response.ok) fail('LOCAL_AI_UNAVAILABLE',502);
        const parsed=z.object({response:z.string().max(100000)}).parse(await response.json());
        draft=parsed.response;
      }
      await prisma.$transaction([
        prisma.aiUsage.update({where:{id:usage.id},data:{status:'DONE',actual:reserved}}),
        prisma.auditLog.create({data:{action:'ai.draft.created',entity:'ai_usage',entityId:usage.id,actorId:req.user!.sub,meta:{module:body.module,provider:body.provider}}})
      ]);
      return {draft,usageId:usage.id,requiresHumanReview:true};
    } catch {
      await prisma.aiUsage.update({where:{id:usage.id},data:{status:'FAILED',actual:reserved}});
      fail('AI_DRAFT_FAILED',502);
    }
  });
}
