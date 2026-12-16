import { registerEinvoice } from './einvoice.js';
import { registerLiveSupplier } from './supplier-live.js';
import { registerTwilio } from './twilio.js';
import { registerLedger } from './ledger.js';
import { registerAi } from './ai.js';
import { registerErp } from './erp.js';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { z } from 'zod';
import { prisma } from '@maas/db';
import { customerCreateSchema, propertyCreateSchema, assetCreateSchema, serviceCaseCreateSchema, workOrderCreateSchema, appointmentCreateSchema, materialCreateSchema, hasPermission, type Permission, type Role } from '@maas/shared';
import { signSession, verifySession } from '@maas/security';
import { FixtureSupplierAdapter, FixtureManufacturerAdapter } from '@maas/integrations';
import { callEventSchema } from '@maas/voice';
import { enqueueJob, claimNextJob, heartbeatJob, markJobRunning, completeJob, failJob, reclaimExpiredLeases, cancelJob, setKillSwitch, getKillSwitch, sweepTimedOutJobs } from './engine/job-engine.js';
import { startWorkflowInstance, getWorkflowInstance, decideApproval, cancelWorkflowInstance } from './engine/workflow-engine.js';
import { runServiceCaseWorkflow, finalizeApprovedServiceCaseWorkflow, ensureServiceCaseWorkflow } from './engine/service-case-workflow.js';
import { createHash, randomBytes, pbkdf2Sync } from 'node:crypto';

type AuthedRequest = FastifyRequest & { user?: { sub: string; role: Role; deviceId: string; email: string } };

function securityConfig() {
  const jwtSecret = process.env.MAAS_JWT_SECRET || '';
  const deviceEnrollSecret = process.env.MAAS_DEVICE_ENROLL_SECRET || '';
  if (jwtSecret.length < 32 || deviceEnrollSecret.length < 24 ||
      jwtSecret.startsWith('change-me') || deviceEnrollSecret.startsWith('change-me')) {
    throw new Error('SECURITY_SECRETS_REQUIRED: set MAAS_JWT_SECRET (32+ chars) and MAAS_DEVICE_ENROLL_SECRET (24+ chars)');
  }
  return { jwtSecret, deviceEnrollSecret,
    callRecordingDefault: (process.env.MAAS_CALL_RECORDING_DEFAULT || 'false').toLowerCase() === 'true' };
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = pbkdf2Sync(password, salt, 100000, 32, 'sha256').toString('hex');
  return `pbkdf2:${salt}:${hash}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  if (stored.startsWith('pbkdf2:')) {
    const [, salt, hash] = stored.split(':');
    const calc = pbkdf2Sync(password, salt, 100000, 32, 'sha256').toString('hex');
    return calc === hash;
  }
  // legacy dev seed sha256
  const legacy = createHash('sha256').update(`maas:${password}`).digest('hex');
  return legacy === stored;
}

async function audit(action: string, entity: string, entityId: string | undefined, actorId: string | undefined, meta?: Record<string, unknown>) {
  await prisma.auditLog.create({ data: { action, entity, entityId, actorId, meta: (meta ?? {}) as any } });
}

export async function buildApp() {
  const config = securityConfig();
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: false });

  app.get('/health', async () => ({ status: 'ok', service: 'maas-api' }));
  app.get('/health/ready', async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { status: 'ready' };
  });

  const loginAttempts=new Map<string,{count:number;until:number}>();
  app.addHook('onRequest',async (req,reply)=>{
    if(req.url.split('?')[0]!=='/auth/login' || req.method!=='POST') return;
    const now=Date.now();
    for(const [key,value] of loginAttempts) if(value.until<=now) loginAttempts.delete(key);
    const entry=loginAttempts.get(req.ip)??{count:0,until:now+15*60*1000};
    if(entry.count>=20 || (!loginAttempts.has(req.ip) && loginAttempts.size>=10000))
      return reply.code(429).send({error:'LOGIN_RATE_LIMIT'});
    entry.count++;loginAttempts.set(req.ip,entry);
  });
  // No public registration endpoint by design.
  app.post('/auth/register', async (_req, reply) => {
    return reply.code(404).send({ error: 'NOT_FOUND' });
  });

  app.post('/auth/device/enroll', async (req, reply) => {
    const body = z.object({
      enrollSecret: z.string().min(1),
      name: z.string().min(1),
      deviceType: z.string().min(1),
      fingerprint: z.string().min(8)
    }).parse(req.body);
    if (body.enrollSecret !== config.deviceEnrollSecret) return reply.code(403).send({ error: 'FORBIDDEN' });
    const device = await prisma.device.upsert({
      where: { fingerprint: body.fingerprint },
      update: { name: body.name, deviceType: body.deviceType },
      create: { name: body.name, deviceType: body.deviceType, fingerprint: body.fingerprint, status: 'ACTIVE' }
    });
    await audit('device.enrolled', 'device', device.id, undefined, { deviceType: device.deviceType });
    return { device: { id: device.id, name: device.name, status: device.status } };
  });

  app.post('/auth/login', async (req, reply) => {
    const body = z.object({ email: z.string().email(), password: z.string().min(1), deviceFingerprint: z.string().min(8) }).parse(req.body);
    const device = await prisma.device.findUnique({ where: { fingerprint: body.deviceFingerprint } });
    if (!device || device.status !== 'ACTIVE') return reply.code(403).send({ error: 'DEVICE_NOT_AUTHORIZED' });
    const user = await prisma.user.findUnique({ where: { email: body.email }, include: { role: true } });
    if (!user || user.status !== 'ACTIVE' || !verifyPassword(body.password, user.passwordHash)) return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });
    const token = await signSession({ sub: user.id, role: user.role.name as Role, deviceId: device.id, email: user.email }, config.jwtSecret);
    await prisma.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    await audit('auth.login', 'user', user.id, user.id, { deviceId: device.id });
    return { token, user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role.name } };
  });

  async function requireAuth(req: AuthedRequest, reply: FastifyReply) {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return reply.code(401).send({ error: 'UNAUTHORIZED' });
    try {
      req.user = await verifySession(header.slice(7), config.jwtSecret);
    } catch {
      return reply.code(401).send({ error: 'UNAUTHORIZED' });
    }
    const device = await prisma.device.findUnique({ where: { id: req.user!.deviceId } });
    if (!device || device.status !== 'ACTIVE') return reply.code(403).send({ error: 'DEVICE_NOT_AUTHORIZED' });
    const user = await prisma.user.findUnique({ where: { id: req.user!.sub }, include: { role: true } });
    if (!user || user.status !== 'ACTIVE') return reply.code(401).send({ error: 'SESSION_REVOKED' });
    req.user = { ...req.user!, role: user.role.name as Role, email: user.email };
  }

  function requirePerm(permission: Permission) {
    return async (req: AuthedRequest, reply: FastifyReply) => {
      await requireAuth(req, reply);
      if (reply.sent) return;
      if (!req.user || !hasPermission(req.user.role, permission)) return reply.code(403).send({ error: 'FORBIDDEN' });
    };
  }

  registerErp(app, requirePerm);
  registerLedger(app, requirePerm);
  registerEinvoice(app, requirePerm);
  registerTwilio(app);
  registerLiveSupplier(app, requirePerm);
  registerAi(app, requirePerm);
  app.get('/me', { preHandler: [requireAuth] }, async (req: AuthedRequest) => ({ user: req.user }));

  app.get('/customers', { preHandler: [requirePerm('customers:read' as Permission)] }, async (req:AuthedRequest) => ({ items: await prisma.customer.findMany({ where:req.user!.role==='MONTEUR'?{serviceCases:{some:{workOrders:{some:{assignedUserId:req.user!.sub}}}}}:{}, orderBy: { createdAt: 'desc' } }) }));
  app.post('/customers', { preHandler: [requirePerm('customers:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = customerCreateSchema.parse(req.body);
    const created = await prisma.customer.create({
      data: {
        companyName: body.companyName,
        firstName: body.firstName,
        lastName: body.lastName,
        email: body.email,
        phone: body.phone,
        notes: body.notes,
        street: body.address?.street,
        zip: body.address?.zip,
        city: body.address?.city,
        country: body.address?.country ?? 'DE'
      }
    });
    await audit('customer.created', 'customer', created.id, req.user?.sub);
    return created;
  });

  app.get('/properties', { preHandler: [requirePerm('customers:read' as Permission)] }, async (req:AuthedRequest) => ({ items: await prisma.property.findMany({ where:req.user!.role==='MONTEUR'?{serviceCases:{some:{workOrders:{some:{assignedUserId:req.user!.sub}}}}}:{}, include: { customer: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/properties', { preHandler: [requirePerm('customers:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = propertyCreateSchema.parse(req.body);
    const created = await prisma.property.create({ data: { customerId: body.customerId, name: body.name, street: body.address.street, zip: body.address.zip, city: body.address.city, country: body.address.country ?? 'DE', accessNotes: body.accessNotes } });
    await audit('property.created', 'property', created.id, req.user?.sub);
    return created;
  });

  app.get('/assets', { preHandler: [requirePerm('cases:read' as Permission)] }, async (req:AuthedRequest) => ({ items: await prisma.asset.findMany({ where:req.user!.role==='MONTEUR'?{serviceCases:{some:{workOrders:{some:{assignedUserId:req.user!.sub}}}}}:{}, include: { property: true, manufacturer: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/assets', { preHandler: [requirePerm('cases:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = assetCreateSchema.parse(req.body);
    const created = await prisma.asset.create({ data: body });
    await audit('asset.created', 'asset', created.id, req.user?.sub);
    return created;
  });

  app.get('/service-cases', { preHandler: [requirePerm('cases:read' as Permission)] }, async (req:AuthedRequest) => ({ items: await prisma.serviceCase.findMany({ where:req.user!.role==='MONTEUR'?{workOrders:{some:{assignedUserId:req.user!.sub}}}:{}, include: { customer: true, property: true, asset: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/service-cases', { preHandler: [requirePerm('cases:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = serviceCaseCreateSchema.parse(req.body);
    const created = await prisma.serviceCase.create({ data: body });
    await audit('service_case.created', 'service_case', created.id, req.user?.sub, { priority: created.priority, source: created.source });
    return created;
  });

  app.get('/work-orders', { preHandler: [requirePerm('workorders:read' as Permission)] }, async (req: AuthedRequest) => ({ items: await prisma.workOrder.findMany({ where: req.user!.role==='MONTEUR'?{assignedUserId:req.user!.sub}:{}, include: { serviceCase: true, assignedUser: {select:{id:true,displayName:true}}, appointments: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/work-orders', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = workOrderCreateSchema.parse(req.body);
    const created = await prisma.workOrder.create({ data: {...body,status:'PLANNED'} });
    await audit('work_order.created', 'work_order', created.id, req.user?.sub);
    return created;
  });

  app.get('/appointments', { preHandler: [requirePerm('appointments:read' as Permission)] }, async (req: AuthedRequest) => ({ items: await prisma.appointment.findMany({ where:req.user!.role==='MONTEUR'?{workOrder:{assignedUserId:req.user!.sub}}:{}, include: { workOrder: true }, orderBy: { startAt: 'asc' } }) }));
  app.post('/appointments', { preHandler: [requirePerm('appointments:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = appointmentCreateSchema.parse(req.body);
    if (new Date(body.endAt)<=new Date(body.startAt)) throw Object.assign(new Error('INVALID_TIME_RANGE'),{statusCode:400});
    const created = await prisma.appointment.create({ data: { ...body, status:'PROPOSED', startAt: new Date(body.startAt), endAt: new Date(body.endAt) } });
    await audit('appointment.created', 'appointment', created.id, req.user?.sub, { status: created.status, requiresHumanApprovalForBinding: true });
    return created;
  });

  app.get('/materials', { preHandler: [requirePerm('materials:read' as Permission)] }, async () => ({ items: await prisma.material.findMany({ include: { supplier: true, manufacturer: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/materials', { preHandler: [requirePerm('materials:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = materialCreateSchema.parse(req.body);
    const created = await prisma.material.create({ data: body });
    await audit('material.created', 'material', created.id, req.user?.sub);
    return created;
  });

  app.get('/suppliers', { preHandler: [requirePerm('materials:read' as Permission)] }, async () => ({ items: await prisma.supplier.findMany({ orderBy: { name: 'asc' } }) }));
  app.post('/suppliers', { preHandler: [requirePerm('materials:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = z.object({ name: z.string().min(1), email: z.string().email().optional(), phone: z.string().optional(), website: z.string().optional() }).parse(req.body);
    const created = await prisma.supplier.create({ data: body });
    await audit('supplier.created', 'supplier', created.id, req.user?.sub);
    return created;
  });
  app.get('/manufacturers', { preHandler: [requirePerm('materials:read' as Permission)] }, async () => ({ items: await prisma.manufacturer.findMany({ orderBy: { name: 'asc' } }) }));
  app.post('/manufacturers', { preHandler: [requirePerm('materials:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = z.object({ name: z.string().min(1), website: z.string().optional(), supportPhone: z.string().optional() }).parse(req.body);
    const created = await prisma.manufacturer.create({ data: body });
    await audit('manufacturer.created', 'manufacturer', created.id, req.user?.sub);
    return created;
  });

  app.get('/integrations/supplier/search',{preHandler:[requirePerm('materials:read')]},async req=>{
    const {q}=z.object({q:z.string().min(1).max(100)}).parse(req.query);
    return {mode:'fixture',items:await new FixtureSupplierAdapter().searchProducts(q)};
  });
  app.get('/integrations/manufacturer/lookup',{preHandler:[requirePerm('materials:read')]},async req=>{
    const {serial}=z.object({serial:z.string().min(1).max(100)}).parse(req.query);
    return {mode:'fixture',item:await new FixtureManufacturerAdapter().lookupBySerial(serial)};
  });
  app.post('/voice/manual',{preHandler:[requirePerm('voice:manage')]},async (req:AuthedRequest)=>{
    const body=z.object({fromNumber:z.string().min(3).max(60),toNumber:z.string().min(3).max(60),summary:z.string().min(1).max(12000),customerId:z.string().uuid().optional(),urgency:z.enum(['NORMAL','HIGH','EMERGENCY']).default('NORMAL')}).parse(req.body);
    return prisma.$transaction(async tx=>{
      const call=await tx.callRecord.create({data:{fromNumber:body.fromNumber,toNumber:body.toNumber,customerId:body.customerId,endedAt:new Date(),recordingEnabled:false}});
      const summary=await tx.callSummary.create({data:{callRecordId:call.id,summary:body.summary,urgency:body.urgency}});
      await tx.auditLog.create({data:{action:'voice.manual.created',entity:'call_record',entityId:call.id,actorId:req.user!.sub}});
      return {call,summary};
    });
  });
  app.get('/voice/calls', { preHandler: [requirePerm('voice:read' as Permission)] }, async () => ({ items: await prisma.callRecord.findMany({ include: { summary: true, customer: true, serviceCase: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/voice/events/call-started', { preHandler: [requirePerm('voice:manage' as Permission)] }, async (req: AuthedRequest) => {
    const body = callEventSchema.parse(req.body);
    const created = await prisma.callRecord.create({ data: { externalCallId: body.externalCallId, fromNumber: body.fromNumber, toNumber: body.toNumber, startedAt: body.startedAt ? new Date(body.startedAt) : new Date(), transcript: body.transcript, recordingEnabled: config.callRecordingDefault } });
    await audit('voice.call_started', 'call_record', created.id, req.user?.sub, { provider: body.provider });
    return created;
  });
  app.post('/voice/events/call-ended', { preHandler: [requirePerm('voice:manage' as Permission)] }, async (req: AuthedRequest) => {
    const body = z.object({ callRecordId: z.string().uuid(), endedAt: z.string().datetime().optional(), transcript: z.string().optional(), summary: z.string().min(1), intent: z.string().optional(), urgency: z.string().optional(), nextAction: z.string().optional() }).parse(req.body);
    const updated = await prisma.callRecord.update({ where: { id: body.callRecordId }, data: { endedAt: body.endedAt ? new Date(body.endedAt) : new Date(), transcript: body.transcript } });
    const summary = await prisma.callSummary.upsert({ where: { callRecordId: updated.id }, update: { summary: body.summary, intent: body.intent, urgency: body.urgency, nextAction: body.nextAction }, create: { callRecordId: updated.id, summary: body.summary, intent: body.intent, urgency: body.urgency, nextAction: body.nextAction } });
    await audit('voice.call_ended', 'call_record', updated.id, req.user?.sub, { summaryId: summary.id });
    return { callRecord: updated, summary };
  });



  app.get('/dispatch/technicians',{preHandler:[requirePerm('workorders:write')]},async()=>({items:await prisma.user.findMany({where:{status:'ACTIVE',role:{name:'MONTEUR'}},select:{id:true,displayName:true}})}));
  app.post('/work-orders/:id/assign',{preHandler:[requirePerm('workorders:write')]},async (req:AuthedRequest,reply)=>{
    const body=z.object({userId:z.string().uuid()}).parse(req.body);
    const technician=await prisma.user.findFirst({where:{id:body.userId,status:'ACTIVE',role:{name:'MONTEUR'}}});
    if(!technician) return reply.code(400).send({error:'TECHNICIAN_NOT_FOUND'});
    const changed=await prisma.workOrder.updateMany({where:{id:(req.params as any).id,status:'PLANNED'},data:{assignedUserId:body.userId}});
    if(!changed.count) return reply.code(409).send({error:'ORDER_NOT_PLANNED'});
    await audit('work_order.assigned','work_order',(req.params as any).id,req.user!.sub,{userId:body.userId});
    return {ok:true};
  });

  app.post('/work-orders/:id/status',{preHandler:[requireAuth]},async (req:AuthedRequest,reply)=>{
    const body=z.object({status:z.enum(['IN_PROGRESS','DONE']),summary:z.string().max(4000).optional()}).parse(req.body);
    const order=await prisma.workOrder.findUnique({where:{id:(req.params as any).id}});
    if(!order) return reply.code(404).send({error:'NOT_FOUND'});
    if(req.user!.role==='MONTEUR' ? order.assignedUserId!==req.user!.sub : !hasPermission(req.user!.role,'workorders:write')) return reply.code(403).send({error:'FORBIDDEN'});
    if(!((order.status==='PLANNED' && body.status==='IN_PROGRESS') || (order.status==='IN_PROGRESS' && body.status==='DONE'))) return reply.code(409).send({error:'INVALID_TRANSITION'});
    const changed=await prisma.workOrder.updateMany({where:{id:order.id,status:order.status},data:body});
    if(!changed.count) return reply.code(409).send({error:'VERSION_CONFLICT'});
    await audit('work_order.status','work_order',order.id,req.user!.sub,{status:body.status});
    return {ok:true};
  });
  app.post('/appointments/:id/confirm',{preHandler:[requirePerm('workorders:write')]},async (req:AuthedRequest,reply)=>{
    const changed=await prisma.appointment.updateMany({where:{id:(req.params as any).id,status:'PROPOSED'},data:{status:'CONFIRMED'}});
    if(!changed.count) return reply.code(409).send({error:'INVALID_TRANSITION'});
    await audit('appointment.confirmed','appointment',(req.params as any).id,req.user!.sub);
    return {ok:true};
  });
  app.get('/system/users',{preHandler:[requirePerm('users:manage')]},async()=>({items:await prisma.user.findMany({select:{id:true,email:true,displayName:true,status:true,role:{select:{name:true}}}})}));
  app.get('/system/devices',{preHandler:[requirePerm('devices:manage')]},async()=>({items:await prisma.device.findMany({select:{id:true,name:true,deviceType:true,status:true,lastSeenAt:true}})}));
  app.post('/system/devices/:id/revoke',{preHandler:[requirePerm('devices:manage')]},async (req:AuthedRequest)=>{
    const device=await prisma.device.update({where:{id:(req.params as any).id},data:{status:'REVOKED'}});
    await audit('device.revoked','device',device.id,req.user!.sub);
    return {ok:true};
  });
  app.post('/system/users',{preHandler:[requirePerm('users:manage')]},async (req:AuthedRequest)=>{
    const body=z.object({email:z.string().email(),displayName:z.string().min(1).max(100),password:z.string().min(12).max(200),role:z.enum(['GESCHAEFTSFUEHRUNG','BUERO','DISPOSITION','MONTEUR','BUCHHALTUNG','ADMIN'])}).parse(req.body);
    const role=await prisma.role.upsert({where:{name:body.role},create:{name:body.role},update:{}});
    const user=await prisma.user.create({data:{email:body.email,displayName:body.displayName,passwordHash:hashPassword(body.password),roleId:role.id},select:{id:true,email:true,displayName:true}});
    await audit('user.created','user',user.id,req.user!.sub,{role:body.role});
    return user;
  });

  app.get('/audit-logs', { preHandler: [requirePerm('audit:read' as Permission)] }, async () => ({ items: await prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }) }));

  // --- Automation (MAAS-03.01/03.02) ---
  app.get('/automation/overview', { preHandler: [requirePerm('workorders:read' as Permission)] }, async () => {
    const [instances, jobs, dead, approvals, kill] = await Promise.all([
      prisma.workflowInstance.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { definition: true, steps: true } }),
      prisma.jobExecution.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.deadLetterJob.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.approvalRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      getKillSwitch()
    ]);
    return { killSwitch: kill, workflows: instances, jobs, deadLetter: dead, approvals };
  });

  app.get('/workflows/instances', { preHandler: [requirePerm('workorders:read' as Permission)] }, async () => ({ items: await prisma.workflowInstance.findMany({ orderBy: { createdAt: 'desc' }, include: { definition: true, steps: true } }) }));
  app.get('/workflows/instances/:id', { preHandler: [requirePerm('workorders:read' as Permission)] }, async (req) => getWorkflowInstance((req.params as any).id));
  app.post('/workflows/service-case/:serviceCaseId/start', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    if (await getKillSwitch()) return reply.code(409).send({ error: 'AUTOMATION_STOPPED' });
    await ensureServiceCaseWorkflow();
    return runServiceCaseWorkflow((req.params as any).serviceCaseId, req.user?.sub);
  });

  app.post('/approvals/:id/decide', { preHandler: [requirePerm('workflows:approve' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = z.object({ decision: z.enum(['APPROVED','REJECTED']), reason: z.string().optional() }).parse(req.body);
    if (await getKillSwitch()) return reply.code(409).send({ error: 'AUTOMATION_STOPPED' });
    const approval = await decideApproval((req.params as any).id, body.decision, req.user!.sub, body.reason);
    if (body.decision === 'APPROVED') {
      const full = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } });
      if (full.instanceId) await finalizeApprovedServiceCaseWorkflow(full.instanceId, req.user!.sub);
    }
    return { approval };
  });

  app.get('/jobs', { preHandler: [requirePerm('workorders:read' as Permission)] }, async () => ({ items: await prisma.jobExecution.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }) }));
  app.get('/jobs/dead-letter', { preHandler: [requirePerm('workorders:read' as Permission)] }, async () => ({ items: await prisma.deadLetterJob.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }) }));
  app.post('/jobs/enqueue', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req, reply) => {
    if (await getKillSwitch()) return reply.code(409).send({ error: 'AUTOMATION_STOPPED' });
    const body = z.object({ jobType: z.string().min(1), payload: z.record(z.unknown()).optional(), queue: z.string().optional(), idempotencyKey: z.string().optional(), maxAttempts: z.number().int().min(1).max(10).optional(), timeoutMs: z.number().int().min(100).optional() }).parse(req.body);
    return enqueueJob(body);
  });
  app.post('/jobs/:id/cancel', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest) => ({ cancelled: await cancelJob((req.params as any).id, req.user?.sub) }));
  app.post('/jobs/reclaim-expired', { preHandler: [requirePerm('workorders:write' as Permission)] }, async () => ({ reclaimed: await reclaimExpiredLeases() }));
  app.post('/jobs/sweep-timeouts', { preHandler: [requirePerm('workorders:write' as Permission)] }, async () => ({ timedOut: await sweepTimedOutJobs() }));
  app.post('/system/kill-switch', { preHandler: [requirePerm('devices:manage' as Permission)] }, async (req: AuthedRequest) => {
    const body = z.object({ enabled: z.boolean() }).parse(req.body);
    await setKillSwitch(body.enabled, req.user?.sub);
    return { enabled: body.enabled };
  });
  app.get('/system/kill-switch', { preHandler: [requirePerm('workorders:read' as Permission)] }, async () => ({ enabled: await getKillSwitch() }));


  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: err.issues });
    const anyErr = err as any;
    const status = anyErr.statusCode || 500;
    if (anyErr.code==='P2034' || anyErr.code==='P2002') return reply.code(409).send({error:'CONFLICT'});
    return reply.code(status).send({ error: status === 500 ? 'INTERNAL_ERROR' : (anyErr.message || 'ERROR') });
  });

  return app;
}
