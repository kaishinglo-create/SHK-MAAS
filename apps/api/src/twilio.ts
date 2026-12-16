import twilio from 'twilio';
import formbody from '@fastify/formbody';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { prisma } from '@maas/db';
import { z } from 'zod';

export function registerTwilio(app:FastifyInstance) {
  app.register(formbody);
  function config() {
    const {MAAS_TWILIO_ACCOUNT_SID:account,MAAS_TWILIO_AUTH_TOKEN:token,MAAS_TWILIO_PUBLIC_ORIGIN:origin,MAAS_TWILIO_FORWARD_TO:forward}=process.env;
    if(process.env.MAAS_TWILIO_ENABLED!=='true' || !account || !token || !origin || !forward) return null;
    try {
      const url=new URL(origin);
      if(url.protocol!=='https:' || url.username || url.password || url.pathname!=='/' || url.search || url.hash || !/^\+[1-9]\d{7,14}$/.test(forward)) return null;
      return {account,token,origin:url.origin,forward};
    } catch {return null;}
  }
  async function verified(req:FastifyRequest,reply:FastifyReply,path:string) {
    const c=config();
    if(!c) {reply.code(404).send();return null;}
    const body=req.body as Record<string,unknown>;
    const sig=req.headers['x-twilio-signature'];
    if(req.url!==path || req.headers['content-type']?.split(';')[0]!=='application/x-www-form-urlencoded' ||
       !body || typeof sig!=='string' || Object.values(body).some(v=>typeof v!=='string') ||
       body.AccountSid!==c.account || !twilio.validateRequest(c.token,sig,c.origin+path,body as Record<string,string>)) {
      reply.code(403).send();return null;
    }
    const parsed=z.object({CallSid:z.string().regex(/^CA[0-9a-fA-F]{32}$/),From:z.string().min(1).max(60),To:z.string().min(1).max(60),CallStatus:z.string().max(40).optional()}).safeParse(body);
    if(!parsed.success) {reply.code(400).send();return null;}
    return {c,body:parsed.data};
  }
  app.post('/twilio/voice',async(req,reply)=>{
    const verifiedCall=await verified(req,reply,'/twilio/voice');if(!verifiedCall)return;
    const {c,body}=verifiedCall;
    await prisma.$transaction(async tx=>{
      const key='voice:'+body.CallSid;
      const inserted=await tx.voiceEvent.createMany({data:[{key}],skipDuplicates:true});
      if(!inserted.count)return;
      const call=await tx.callRecord.create({data:{externalCallId:body.CallSid,fromNumber:body.From,toNumber:body.To,recordingEnabled:false}});
      await tx.auditLog.create({data:{action:'voice.twilio.started',entity:'call_record',entityId:call.id}});
    });
    const response=new twilio.twiml.VoiceResponse();
    response.dial({record:'do-not-record'}).number(c.forward);
    return reply.type('text/xml').send(response.toString());
  });
  app.post('/twilio/status',async(req,reply)=>{
    const verifiedCall=await verified(req,reply,'/twilio/status');if(!verifiedCall)return;
    const {body}=verifiedCall;
    if(!body.CallStatus || !['queued','ringing','in-progress','completed','busy','failed','no-answer','canceled'].includes(body.CallStatus)) return reply.code(400).send();
    await prisma.$transaction(async tx=>{
      const inserted=await tx.voiceEvent.createMany({data:[{key:'status:'+body.CallSid+':'+body.CallStatus}],skipDuplicates:true});
      if(!inserted.count)return;
      const call=await tx.callRecord.findFirst({where:{externalCallId:body.CallSid}});
      if(call && ['completed','busy','failed','no-answer','canceled'].includes(body.CallStatus!)) {
        await tx.callRecord.update({where:{id:call.id},data:{endedAt:new Date()}});
        await tx.auditLog.create({data:{action:'voice.twilio.ended',entity:'call_record',entityId:call.id,meta:{status:body.CallStatus}}});
      }
    });
    return reply.code(204).send();
  });
}
