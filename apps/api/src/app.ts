import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { z } from 'zod';
import { prisma } from '@maas/db';
import { customerCreateSchema, propertyCreateSchema, assetCreateSchema, serviceCaseCreateSchema, workOrderCreateSchema, appointmentCreateSchema, materialCreateSchema, hasPermission, calculators, calculateShk, businessCatalog, businessKinds, businessAlerts, validateBusiness, type Permission, type Role } from '@maas/shared';
import { signSession, verifySession } from '@maas/security';
import { callEventSchema } from '@maas/voice';
import { enqueueJob, claimNextJob, heartbeatJob, markJobRunning, completeJob, failJob, reclaimExpiredLeases, cancelJob, setKillSwitch, getKillSwitch, sweepTimedOutJobs } from './engine/job-engine.js';
import { startWorkflowInstance, getWorkflowInstance, decideApproval, cancelWorkflowInstance } from './engine/workflow-engine.js';
import { runServiceCaseWorkflow, finalizeApprovedServiceCaseWorkflow, ensureServiceCaseWorkflow } from './engine/service-case-workflow.js';
import { createHash, randomBytes, pbkdf2Sync } from 'node:crypto';
import { extractHints, localExtract } from './shk-extraction.js';
import { createUbl, ublInput } from './shk-ubl.js';

type AuthedRequest = FastifyRequest & { user?: { sub: string; role: Role; deviceId: string; email: string } };

const config = {
  jwtSecret: process.env.MAAS_JWT_SECRET || 'change-me-local-jwt-secret-min-32-chars',
  deviceEnrollSecret: process.env.MAAS_DEVICE_ENROLL_SECRET || 'change-me-device-enroll-secret',
  allowPublicRegistration: (process.env.MAAS_ALLOW_PUBLIC_REGISTRATION || 'false').toLowerCase() === 'true',
  callRecordingDefault: (process.env.MAAS_CALL_RECORDING_DEFAULT || 'false').toLowerCase() === 'true'
};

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
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: false });

  app.get('/health', async () => ({ status: 'ok', service: 'maas-api' }));
  app.get('/health/ready', async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { status: 'ready' };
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
  }

  function requirePerm(permission: Permission) {
    return async (req: AuthedRequest, reply: FastifyReply) => {
      await requireAuth(req, reply);
      if (reply.sent) return;
      if (!req.user || !hasPermission(req.user.role, permission)) return reply.code(403).send({ error: 'FORBIDDEN' });
    };
  }

  // SHK tools and local business records. These routes have no external side effects.
  const allowedKinds: Record<Role, string[]> = {
    ADMIN: businessKinds, GESCHAEFTSFUEHRUNG: businessKinds,
    BUERO: businessKinds.filter(k=>!['INVOICE','EXPENSE'].includes(k)),
    DISPOSITION: ['PROJECT','DAILY_LOG','MATERIAL_REPORT','VEHICLE','TRIP','MONITOR_READING','CALL_INTAKE','MAINTENANCE','TIME_ENTRY','ABSENCE'],
    MONTEUR: ['DAILY_LOG','MATERIAL_REPORT','TRIP','MONITOR_READING','TIME_ENTRY','ABSENCE'],
    BUCHHALTUNG: ['PROJECT','QUOTE','INVOICE','EXPENSE','TIME_ENTRY','ABSENCE','TRIP','VEHICLE','DOCUMENT']
  };
  function canKind(user: AuthedRequest['user'], kind: string) {
    return !!user && (allowedKinds[user.role]?.includes(kind) ?? false);
  }
  function parseRecord(kind: string, value: unknown) {
    try { return validateBusiness(kind, value); }
    catch (e) { throw Object.assign(new Error(e instanceof Error ? e.message : 'Ungültige Eingabe'), {statusCode:400}); }
  }
  function selfOnly(user: AuthedRequest['user'], kind: string, payload: Record<string,string|number>) {
    return user?.role==='MONTEUR' && ['TIME_ENTRY','ABSENCE'].includes(kind) && payload.employee!==user.sub;
  }
  app.get('/shk/catalog', {preHandler:[requirePerm('business:read')]}, async (req:AuthedRequest) => ({
    calculators: calculators.map(({id,label,fields,unit,note})=>({id,label,fields,unit,note})),
    kinds: Object.fromEntries(Object.entries(businessCatalog).filter(([k])=>canKind(req.user,k)))
  }));
  app.post('/shk/calculate', {preHandler:[requirePerm('business:read')]}, async (req) => {
    const body=z.object({id:z.string(),values:z.record(z.unknown())}).parse(req.body);
    try { return calculateShk(body.id,body.values); }
    catch(e){throw Object.assign(new Error(e instanceof Error?e.message:'Rechenfehler'),{statusCode:400});}
  });
  app.get('/shk/projects/:id/costs', {preHandler:[requirePerm('business:read')]}, async (req:AuthedRequest,reply)=>{
    if(!canKind(req.user,'PROJECT')||!canKind(req.user,'EXPENSE'))return reply.code(403).send({error:'FORBIDDEN'});
    const id=z.string().uuid().parse((req.params as {id:string}).id);
    const project=await prisma.businessRecord.findUnique({where:{id}});
    if(!project||project.kind!=='PROJECT')return reply.code(404).send({error:'NOT_FOUND'});
    const expenses=await prisma.businessRecord.findMany({where:{projectId:id,kind:'EXPENSE',status:'APPROVED'}});
    const netCents=expenses.reduce((sum,r)=>{const p=r.payload as Record<string,number>;return sum+Number(p.grossCents)-Number(p.taxCents);},0);
    const budgetCents=Number((project.payload as Record<string,number>).budgetCents??0);
    return {netCents,budgetCents,remainingCents:budgetCents-netCents,expenseCount:expenses.length};
  });
  app.get('/shk/records/:id/reminder', {preHandler:[requirePerm('invoices:approve')]}, async (req:AuthedRequest,reply)=>{
    const id=z.string().uuid().parse((req.params as {id:string}).id);
    const record=await prisma.businessRecord.findUnique({where:{id}});
    if(!record||record.kind!=='INVOICE'||record.status!=='APPROVED')return reply.code(409).send({error:'OPEN_INVOICE_REQUIRED'});
    const p=record.payload as Record<string,string|number>;
    if(String(p.dueDate)>=new Date().toISOString().slice(0,10))return reply.code(409).send({error:'NOT_OVERDUE'});
    return {text:'Zahlungserinnerung zum Rechnungsentwurf '+id+'\nLeistung: '+p.title+'\nFällig am: '+p.dueDate+'\nBitte prüfen Sie den offenen Betrag von '+(Number(p.grossCents)/100).toFixed(2)+' EUR.\nBitte vor Versand prüfen und Rechnungsnummer ergänzen.'};
  });
  app.get('/shk/alerts', {preHandler:[requirePerm('business:read')]}, async (req:AuthedRequest)=>{
    const kinds=['INVOICE','VEHICLE','MAINTENANCE','MONITOR_READING'].filter(k=>canKind(req.user,k)&&req.user?.role!=='MONTEUR');
    const records=await prisma.businessRecord.findMany({where:{kind:{in:kinds},status:'APPROVED'}});
    return {items:businessAlerts(records.map(r=>({...r,payload:r.payload as Record<string,string|number>})),new Date().toISOString().slice(0,10))};
  });
  app.get('/shk/mobile/orders', {preHandler:[requirePerm('workorders:read')]}, async (req:AuthedRequest) => ({
    items: await prisma.workOrder.findMany({where:{assignedUserId:req.user!.sub,status:{in:['PLANNED','IN_PROGRESS']}},include:{serviceCase:{include:{customer:true,property:true,asset:true}},appointments:true},orderBy:{createdAt:'desc'},take:200})
  }));
  app.post('/shk/extract', {bodyLimit:4500000,preHandler:[requirePerm('business:write')]}, async (req,reply) => {
    if(process.env.MAAS_LOCAL_OCR_ENABLED!=='true')return reply.code(503).send({error:'LOCAL_OCR_DISABLED'});
    const body=z.object({format:z.enum(['image','pdf']),base64:z.string().min(8).max(4200000).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).parse(req.body);
    const bytes=Buffer.from(body.base64,'base64');
    const pdf=bytes.subarray(0,5).toString()==='%PDF-';
    const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    if(bytes.length>3000000 || (body.format==='pdf'?!pdf:!(png||jpg)))return reply.code(400).send({error:'INVALID_FILE'});
    try { return extractHints(await localExtract(bytes,body.format)); }
    catch { return reply.code(503).send({error:'LOCAL_OCR_UNAVAILABLE'}); }
  });
  app.post('/shk/assistant', {preHandler:[requirePerm('business:read')]}, async (req:AuthedRequest) => {
    const {question}=z.object({question:z.string().min(1).max(1000)}).parse(req.body);
    const q=question.toLowerCase();
    if(/gasgeruch|gasleck|kohlenmonoxid|co alarm/.test(q))return {answer:'Gefahrenbereich verlassen, keine Schalter betätigen und von einem sicheren Ort den örtlichen Notdienst oder 112 verständigen.'};
    const matches=calculators.filter(c=>q.split(/\s+/).some(w=>w.length>=4&&c.label.toLowerCase().includes(w))).slice(0,5);
    if(matches.length)return {answer:'Passende Fachrechner: '+matches.map(c=>c.label).join(', ')+'. Ergebnisse sind Überschläge; Normnachweise separat prüfen.',calculatorIds:matches.map(c=>c.id)};
    if(/telefon|anruf|rückruf/.test(q))return {answer:'Telefonnotiz mit Rückrufnummer, Anliegen und Dringlichkeit im Betriebsbereich anlegen. Live-Telefonie benötigt einen separat eingerichteten Anbieter.'};
    if(/fehlercode|typenschild|foto/.test(q))return {answer:'Hersteller, Modell, Seriennummer und Fehlercode vom Typenschild erfassen. Den Code anhand der Herstellerunterlagen prüfen. Eine automatische Bilderkennung ist noch nicht angebunden.'};
    return {answer:'Ich kann lokale Fachrechner finden und die Bedienung erklären. Frage etwa nach Heizlast, Rohr, Wärmepumpe, Schall oder Telefonnotizen.'};
  });
  app.get('/shk/records', {preHandler:[requirePerm('business:read')]}, async (req:AuthedRequest) => {
    const query=z.object({kind:z.string().optional()}).parse(req.query);
    const kinds=businessKinds.filter(k=>canKind(req.user,k)&&(!query.kind||query.kind===k));
    const items=await prisma.businessRecord.findMany({where:{kind:{in:kinds}},orderBy:{createdAt:'desc'},take:500});
    return {items:items.filter(r=>!selfOnly(req.user,r.kind,r.payload as Record<string,string|number>) && (req.user?.role!=='MONTEUR'||['TIME_ENTRY','ABSENCE'].includes(r.kind)||r.createdBy===req.user.sub))};
  });
  const recordInput=z.object({
    kind:z.string(), payload:z.record(z.unknown()), customerId:z.string().uuid().optional(),
    assetId:z.string().uuid().optional(), projectId:z.string().uuid().optional(), workOrderId:z.string().uuid().optional()
  });
  app.post('/shk/records', {preHandler:[requirePerm('business:write')]}, async (req:AuthedRequest,reply) => {
    const body=recordInput.parse(req.body);
    if(!canKind(req.user,body.kind))return reply.code(403).send({error:'FORBIDDEN'});
    const payload=parseRecord(body.kind,body.payload);
    if(selfOnly(req.user,body.kind,payload))return reply.code(403).send({error:'FORBIDDEN'});
    return prisma.$transaction(async tx=>{
      if(body.workOrderId){
        const order=await tx.workOrder.findUnique({where:{id:body.workOrderId},include:{serviceCase:true}});
        if(!order||(req.user?.role==='MONTEUR'&&order.assignedUserId!==req.user.sub)||(body.customerId&&order.serviceCase.customerId!==body.customerId))throw Object.assign(new Error('Auftrag nicht verfügbar'),{statusCode:400});
      } else if(req.user?.role==='MONTEUR'&&!['TIME_ENTRY','ABSENCE'].includes(body.kind))return reply.code(403).send({error:'ORDER_REQUIRED'});
      if(body.assetId){
        const asset=await tx.asset.findUnique({where:{id:body.assetId},include:{property:true}});
        if(!asset||(body.customerId&&asset.property.customerId!==body.customerId))throw Object.assign(new Error('Anlage passt nicht zum Kunden'),{statusCode:400});
      }
      if(body.customerId && !await tx.customer.findUnique({where:{id:body.customerId}}))throw Object.assign(new Error('Kunde nicht gefunden'),{statusCode:400});
      if(body.projectId){
        const project=await tx.businessRecord.findUnique({where:{id:body.projectId}});
        if(!project||project.kind!=='PROJECT'||!canKind(req.user,'PROJECT')||(body.customerId&&project.customerId&&body.customerId!==project.customerId))throw Object.assign(new Error('Projekt nicht verfügbar'),{statusCode:400});
      }
      const record=await tx.businessRecord.create({data:{kind:body.kind,payload,customerId:body.customerId,assetId:body.assetId,projectId:body.projectId,workOrderId:body.workOrderId,createdBy:req.user!.sub}});
      await tx.auditLog.create({data:{action:'shk.record.created',entity:'business_record',entityId:record.id,actorId:req.user!.sub,meta:{kind:body.kind}}});
      return record;
    });
  });
  app.patch('/shk/records/:id', {preHandler:[requirePerm('business:write')]}, async (req:AuthedRequest,reply) => {
    const id=z.string().uuid().parse((req.params as {id:string}).id);
    const body=z.object({revision:z.number().int().positive(),payload:z.record(z.unknown())}).parse(req.body);
    return prisma.$transaction(async tx=>{
      const current=await tx.businessRecord.findUnique({where:{id}});
      if(!current)return reply.code(404).send({error:'NOT_FOUND'});
      if((req.user?.role==='MONTEUR'&&current.createdBy!==req.user.sub)||!canKind(req.user,current.kind)||selfOnly(req.user,current.kind,current.payload as Record<string,string|number>))return reply.code(403).send({error:'FORBIDDEN'});
      const payload=parseRecord(current.kind,body.payload);
      if(selfOnly(req.user,current.kind,payload))return reply.code(403).send({error:'FORBIDDEN'});
      const updated=await tx.businessRecord.updateMany({where:{id,revision:body.revision,status:'DRAFT'},data:{payload,revision:{increment:1}}});
      if(!updated.count)return reply.code(409).send({error:'REVISION_OR_STATUS_CONFLICT'});
      await tx.auditLog.create({data:{action:'shk.record.updated',entity:'business_record',entityId:id,actorId:req.user!.sub}});
      return tx.businessRecord.findUniqueOrThrow({where:{id}});
    });
  });
  // Unvalidated UBL draft for local validation before any external use.
  app.post('/shk/records/:id/ubl-draft', {preHandler:[requirePerm('invoices:approve')]}, async (req:AuthedRequest,reply)=>{
    const id=z.string().uuid().parse((req.params as {id:string}).id);
    const input=ublInput.parse(req.body);
    const record=await prisma.businessRecord.findUnique({where:{id}});
    if(!record||record.kind!=='INVOICE'||!['APPROVED','PAID'].includes(record.status))return reply.code(409).send({error:'APPROVED_INVOICE_REQUIRED'});
    const xml=createUbl(id,(record.approvedAt??record.createdAt).toISOString().slice(0,10),record.payload as Record<string,string|number>,input);
    await audit('shk.ubl.draft_exported','business_record',id,req.user!.sub);
    return reply.type('application/xml; charset=utf-8').send(xml);
  });
  app.post('/shk/records/:id/transition', {preHandler:[requirePerm('business:approve')]}, async (req:AuthedRequest,reply) => {
    const id=z.string().uuid().parse((req.params as {id:string}).id);
    const body=z.object({revision:z.number().int().positive(),action:z.enum(['APPROVE','PAY','CANCEL'])}).parse(req.body);
    return prisma.$transaction(async tx=>{
      const record=await tx.businessRecord.findUnique({where:{id}});
      if(!record)return reply.code(404).send({error:'NOT_FOUND'});
      if(!canKind(req.user,record.kind))return reply.code(403).send({error:'FORBIDDEN'});
      if(['INVOICE','QUOTE','EXPENSE'].includes(record.kind)&&!hasPermission(req.user!.role,'invoices:approve'))return reply.code(403).send({error:'FORBIDDEN'});
      if(body.action==='PAY'&&(record.kind!=='INVOICE'||record.status!=='APPROVED'))return reply.code(409).send({error:'INVALID_TRANSITION'});
      if(body.action!=='PAY'&&record.status!=='DRAFT')return reply.code(409).send({error:'INVALID_TRANSITION'});
      const status=body.action==='APPROVE'?'APPROVED':body.action==='PAY'?'PAID':'CANCELLED';
      const changed=await tx.businessRecord.updateMany({where:{id,revision:body.revision,status:record.status},data:{status,revision:{increment:1},...(body.action==='APPROVE'?{approvedBy:req.user!.sub,approvedAt:new Date()}:{})}});
      if(!changed.count)return reply.code(409).send({error:'REVISION_OR_STATUS_CONFLICT'});
      await tx.auditLog.create({data:{action:'shk.record.'+status.toLowerCase(),entity:'business_record',entityId:id,actorId:req.user!.sub}});
      return tx.businessRecord.findUniqueOrThrow({where:{id}});
    });
  });

  app.get('/me', { preHandler: [requireAuth] }, async (req: AuthedRequest) => ({ user: req.user }));

  app.get('/customers', { preHandler: [requirePerm('customers:read' as Permission)] }, async () => ({ items: await prisma.customer.findMany({ orderBy: { createdAt: 'desc' } }) }));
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

  app.get('/properties', { preHandler: [requirePerm('customers:read' as Permission)] }, async () => ({ items: await prisma.property.findMany({ include: { customer: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/properties', { preHandler: [requirePerm('customers:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = propertyCreateSchema.parse(req.body);
    const created = await prisma.property.create({ data: { customerId: body.customerId, name: body.name, street: body.address.street, zip: body.address.zip, city: body.address.city, country: body.address.country ?? 'DE', accessNotes: body.accessNotes } });
    await audit('property.created', 'property', created.id, req.user?.sub);
    return created;
  });

  app.get('/assets', { preHandler: [requirePerm('cases:read' as Permission)] }, async () => ({ items: await prisma.asset.findMany({ include: { property: true, manufacturer: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/assets', { preHandler: [requirePerm('cases:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = assetCreateSchema.parse(req.body);
    const created = await prisma.asset.create({ data: body });
    await audit('asset.created', 'asset', created.id, req.user?.sub);
    return created;
  });

  app.get('/service-cases', { preHandler: [requirePerm('cases:read' as Permission)] }, async () => ({ items: await prisma.serviceCase.findMany({ include: { customer: true, property: true, asset: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/service-cases', { preHandler: [requirePerm('cases:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = serviceCaseCreateSchema.parse(req.body);
    const created = await prisma.serviceCase.create({ data: body });
    await audit('service_case.created', 'service_case', created.id, req.user?.sub, { priority: created.priority, source: created.source });
    return created;
  });

  app.get('/work-orders', { preHandler: [requirePerm('workorders:read' as Permission)] }, async () => ({ items: await prisma.workOrder.findMany({ include: { serviceCase: true, assignedUser: true, appointments: true }, orderBy: { createdAt: 'desc' } }) }));
  app.post('/work-orders', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = workOrderCreateSchema.parse(req.body);
    const created = await prisma.workOrder.create({ data: body });
    await audit('work_order.created', 'work_order', created.id, req.user?.sub);
    return created;
  });

  app.get('/appointments', { preHandler: [requirePerm('appointments:read' as Permission)] }, async () => ({ items: await prisma.appointment.findMany({ include: { workOrder: true }, orderBy: { startAt: 'asc' } }) }));
  app.post('/appointments', { preHandler: [requirePerm('appointments:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = appointmentCreateSchema.parse(req.body);
    const created = await prisma.appointment.create({ data: { ...body, startAt: new Date(body.startAt), endAt: new Date(body.endAt) } });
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
  app.post('/workflows/service-case/:serviceCaseId/start', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest) => {
    await ensureServiceCaseWorkflow();
    return runServiceCaseWorkflow((req.params as any).serviceCaseId, req.user?.sub);
  });

  app.post('/approvals/:id/decide', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest) => {
    const body = z.object({ decision: z.enum(['APPROVED','REJECTED']), reason: z.string().optional() }).parse(req.body);
    const approval = await decideApproval((req.params as any).id, body.decision, req.user!.sub, body.reason);
    if (body.decision === 'APPROVED') {
      const full = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } });
      if (full.instanceId) await finalizeApprovedServiceCaseWorkflow(full.instanceId, req.user!.sub);
    }
    return { approval };
  });

  app.get('/jobs', { preHandler: [requirePerm('workorders:read' as Permission)] }, async () => ({ items: await prisma.jobExecution.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }) }));
  app.get('/jobs/dead-letter', { preHandler: [requirePerm('workorders:read' as Permission)] }, async () => ({ items: await prisma.deadLetterJob.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }) }));
  app.post('/jobs/enqueue', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req) => {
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
    return reply.code(status).send({ error: status === 500 ? 'INTERNAL_ERROR' : (anyErr.message || 'ERROR') });
  });

  return app;
}
