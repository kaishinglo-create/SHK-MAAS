import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { z } from 'zod';
import { prisma } from '@maas/db';
import { createHash } from 'node:crypto';
import { customerCreateSchema, propertyCreateSchema, assetCreateSchema, serviceCaseCreateSchema, workOrderCreateSchema, workOrderPatchSchema, workOrderReportDraftSchema, workOrderReportSubmitSchema, appointmentCreateSchema, materialCreateSchema, hasPermission, type Permission, type Role } from '@maas/shared';
import { signSession, verifySession } from '@maas/security';
import { callEventSchema } from '@maas/voice';
import { enqueueJob, claimNextJob, heartbeatJob, markJobRunning, completeJob, failJob, reclaimExpiredLeases, cancelJob, setKillSwitch, getKillSwitch, sweepTimedOutJobs } from './engine/job-engine.js';
import { startWorkflowInstance, getWorkflowInstance, decideApproval, cancelWorkflowInstance } from './engine/workflow-engine.js';
import { runServiceCaseWorkflow, finalizeApprovedServiceCaseWorkflow, recoverApprovedServiceCaseWorkflow, ensureServiceCaseWorkflow, WorkflowStartConflictError, WorkflowRecoveryError } from './engine/service-case-workflow.js';
import { loadApiConfig, type ApiConfig } from './config.js';
import { hashPassword, verifyPassword } from '@maas/shared';

export { hashPassword, verifyPassword };

type AuthedRequest = FastifyRequest & { user?: { sub: string; role: Role; deviceId: string; email: string } };

// Password hashing/verification is centralized in ./password.ts (P0-SEC-002).

async function audit(action: string, entity: string, entityId: string | undefined, actorId: string | undefined, meta?: Record<string, unknown>) {
  await prisma.auditLog.create({ data: { action, entity, entityId, actorId, meta: (meta ?? {}) as any } });
}

export type BuildAppOptions = {
  config?: ApiConfig;
  env?: NodeJS.ProcessEnv;
};

export async function buildApp(options: BuildAppOptions = {}) {
  const config = options.config ?? loadApiConfig(options.env ?? process.env);
  const env = options.env ?? process.env;
  const app = Fastify({ logger: false });
  // Explicit origins only (full-string match by @fastify/cors). No wildcard ports, no null/foreign fallback.
  const corsOriginEnv = (env.MAAS_CORS_ORIGIN || '').trim();
  const corsOrigin = corsOriginEnv
    ? corsOriginEnv.split(',').map((s) => s.trim()).filter(Boolean)
    : false;
  await app.register(cors, { origin: corsOrigin, credentials: false });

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
    if (!user || user.status !== 'ACTIVE') return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });

    const verification = verifyPassword(body.password, user.passwordHash, { allowLegacy: config.allowLegacyPasswordMigration });
    if (!verification.ok) return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });

    if (verification.needsRehash) {
      // P0-SEC-002: migrate legacy hash on successful login.
      // Atomic CAS binds update to the previously read hash; concurrent password change => reject.
      const newHash = hashPassword(body.password);
      try {
        await prisma.$transaction(async (tx) => {
          const updated = await tx.user.updateMany({
            where: { id: user.id, passwordHash: user.passwordHash, status: 'ACTIVE' },
            data: { passwordHash: newHash }
          });
          if (updated.count !== 1) {
            throw new Error('PASSWORD_REHASH_CONFLICT');
          }
          await tx.auditLog.create({
            data: {
              action: 'auth.password_rehashed',
              entity: 'user',
              entityId: user.id,
              actorId: user.id,
              meta: { from: verification.format, to: 'pbkdf2' } as any
            }
          });
        });
      } catch (err) {
        // Do not issue session when migration was not safely completed/recorded.
        if ((err as Error)?.message === 'PASSWORD_REHASH_CONFLICT') {
          return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });
        }
        req.log.error({ err: (err as Error)?.name ?? 'Error', action: 'auth.password_rehash_failed' }, 'password rehash failed');
        return reply.code(503).send({ error: 'AUTH_TEMPORARILY_UNAVAILABLE' });
      }
    }

    const token = await signSession({ sub: user.id, role: user.role.name as Role, deviceId: device.id, email: user.email }, config.jwtSecret);
    await prisma.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    await audit('auth.login', 'user', user.id, user.id, { deviceId: device.id, passwordMigrated: verification.needsRehash });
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

  app.get('/me', { preHandler: [requireAuth] }, async (req: AuthedRequest) => ({ user: req.user }));

  app.get('/customers', { preHandler: [requirePerm('customers:read' as Permission)] }, async (req) => {
    const q = z.object({ q: z.string().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).parse((req as any).query || {});
    const where: any = {};
    if (q.q?.trim()) {
      const term = q.q.trim();
      where.OR = [
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
        { companyName: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
        { city: { contains: term, mode: 'insensitive' } },
      ];
    }
    const [total, items] = await Promise.all([
      prisma.customer.count({ where }),
      prisma.customer.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (q.page-1)*q.pageSize, take: q.pageSize }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
  });
  app.get('/customers/:id', { preHandler: [requirePerm('customers:read' as Permission)] }, async (req, reply) => {
    const item = await prisma.customer.findUnique({ where: { id: (req.params as any).id }, include: { properties: true, serviceCases: true } });
    if (!item) return reply.code(404).send({ error: 'NOT_FOUND' });
    return item;
  });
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
  app.patch('/customers/:id', { preHandler: [requirePerm('customers:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = customerCreateSchema.partial().parse(req.body);
    const id = (req.params as any).id;
    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    const updated = await prisma.customer.update({ where: { id }, data: {
      companyName: body.companyName,
      firstName: body.firstName,
      lastName: body.lastName,
      email: body.email,
      phone: body.phone,
      notes: body.notes,
      street: body.address?.street,
      zip: body.address?.zip,
      city: body.address?.city,
      country: body.address?.country,
    } });
    await audit('customer.updated', 'customer', updated.id, req.user?.sub);
    return updated;
  });

  app.get('/properties', { preHandler: [requirePerm('customers:read' as Permission)] }, async (req) => {
    const q = z.object({ q: z.string().optional(), customerId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).parse((req as any).query || {});
    const where: any = {};
    if (q.customerId) where.customerId = q.customerId;
    if (q.q?.trim()) {
      const term = q.q.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { street: { contains: term, mode: 'insensitive' } },
        { city: { contains: term, mode: 'insensitive' } },
        { zip: { contains: term, mode: 'insensitive' } },
      ];
    }
    const [total, items] = await Promise.all([
      prisma.property.count({ where }),
      prisma.property.findMany({ where, include: { customer: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (q.page-1)*q.pageSize, take: q.pageSize }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
  });
  app.get('/properties/:id', { preHandler: [requirePerm('customers:read' as Permission)] }, async (req, reply) => {
    const item = await prisma.property.findUnique({ where: { id: (req.params as any).id }, include: { customer: true, assets: true, serviceCases: true } });
    if (!item) return reply.code(404).send({ error: 'NOT_FOUND' });
    return item;
  });
  app.post('/properties', { preHandler: [requirePerm('customers:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = propertyCreateSchema.parse(req.body);
    const customer = await prisma.customer.findUnique({ where: { id: body.customerId } });
    if (!customer) return reply.code(400).send({ error: 'INVALID_REFERENCE', message: 'Kunde nicht gefunden.' });
    const created = await prisma.property.create({ data: { customerId: body.customerId, name: body.name, street: body.address.street, zip: body.address.zip, city: body.address.city, country: body.address.country ?? 'DE', accessNotes: body.accessNotes } });
    await audit('property.created', 'property', created.id, req.user?.sub);
    return created;
  });
  app.patch('/properties/:id', { preHandler: [requirePerm('customers:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = propertyCreateSchema.partial().parse(req.body);
    const id = (req.params as any).id;
    const existing = await prisma.property.findUnique({ where: { id }, include: { _count: { select: { assets: true, serviceCases: true } } } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    if (body.customerId && body.customerId !== existing.customerId) {
      const refs = (existing as any)._count;
      if ((refs?.assets ?? 0) > 0 || (refs?.serviceCases ?? 0) > 0) {
        return reply.code(409).send({ error: 'RELATIONSHIP_REASSIGNMENT_BLOCKED', message: 'Objekt ist bereits referenziert und kann nicht einem anderen Kunden zugeordnet werden.' });
      }
      const customer = await prisma.customer.findUnique({ where: { id: body.customerId } });
      if (!customer) return reply.code(400).send({ error: 'INVALID_REFERENCE', message: 'Kunde nicht gefunden.' });
    }
    const updated = await prisma.property.update({ where: { id }, data: {
      customerId: body.customerId,
      name: body.name,
      street: body.address?.street,
      zip: body.address?.zip,
      city: body.address?.city,
      country: body.address?.country,
      accessNotes: body.accessNotes,
    } });
    await audit('property.updated', 'property', updated.id, req.user?.sub);
    return updated;
  });

  app.get('/assets', { preHandler: [requirePerm('cases:read' as Permission)] }, async (req) => {
    const q = z.object({ q: z.string().optional(), propertyId: z.string().uuid().optional(), customerId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).parse((req as any).query || {});
    const where: any = {};
    if (q.propertyId) where.propertyId = q.propertyId;
    if (q.customerId) where.property = { customerId: q.customerId };
    if (q.q?.trim()) {
      const term = q.q.trim();
      where.OR = [
        { type: { contains: term, mode: 'insensitive' } },
        { model: { contains: term, mode: 'insensitive' } },
        { serialNumber: { contains: term, mode: 'insensitive' } },
      ];
    }
    const [total, items] = await Promise.all([
      prisma.asset.count({ where }),
      prisma.asset.findMany({ where, include: { property: { include: { customer: true } }, manufacturer: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (q.page-1)*q.pageSize, take: q.pageSize }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
  });
  app.get('/assets/:id', { preHandler: [requirePerm('cases:read' as Permission)] }, async (req, reply) => {
    const item = await prisma.asset.findUnique({ where: { id: (req.params as any).id }, include: { property: { include: { customer: true } }, manufacturer: true, serviceCases: true } });
    if (!item) return reply.code(404).send({ error: 'NOT_FOUND' });
    return item;
  });
  app.post('/assets', { preHandler: [requirePerm('cases:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = assetCreateSchema.parse(req.body);
    const property = await prisma.property.findUnique({ where: { id: body.propertyId } });
    if (!property) return reply.code(400).send({ error: 'INVALID_REFERENCE', message: 'Objekt nicht gefunden.' });
    const created = await prisma.asset.create({ data: body });
    await audit('asset.created', 'asset', created.id, req.user?.sub);
    return created;
  });
  app.patch('/assets/:id', { preHandler: [requirePerm('cases:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = assetCreateSchema.partial().parse(req.body);
    const id = (req.params as any).id;
    const existing = await prisma.asset.findUnique({ where: { id }, include: { _count: { select: { serviceCases: true } } } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    if (body.propertyId && body.propertyId !== existing.propertyId) {
      const refs = (existing as any)._count;
      if ((refs?.serviceCases ?? 0) > 0) {
        return reply.code(409).send({ error: 'RELATIONSHIP_REASSIGNMENT_BLOCKED', message: 'Anlage ist bereits referenziert und kann nicht einem anderen Objekt zugeordnet werden.' });
      }
      const property = await prisma.property.findUnique({ where: { id: body.propertyId } });
      if (!property) return reply.code(400).send({ error: 'INVALID_REFERENCE', message: 'Objekt nicht gefunden.' });
    }
    const updated = await prisma.asset.update({ where: { id }, data: body });
    await audit('asset.updated', 'asset', updated.id, req.user?.sub);
    return updated;
  });

  app.get('/service-cases', { preHandler: [requirePerm('cases:read' as Permission)] }, async (req) => {
    const q = z.object({
      q: z.string().optional(),
      customerId: z.string().uuid().optional(),
      propertyId: z.string().uuid().optional(),
      status: z.enum(['OPEN','IN_PROGRESS','DONE','CANCELLED']).optional(),
      priority: z.enum(['LOW','NORMAL','HIGH','EMERGENCY']).optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
    }).parse((req as any).query || {});
    const where: any = {};
    if (q.customerId) where.customerId = q.customerId;
    if (q.propertyId) where.propertyId = q.propertyId;
    if (q.status) where.status = q.status;
    if (q.priority) where.priority = q.priority;
    if (q.q?.trim()) {
      const term = q.q.trim();
      where.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
      ];
    }
    const [total, items] = await Promise.all([
      prisma.serviceCase.count({ where }),
      prisma.serviceCase.findMany({ where, include: { customer: true, property: true, asset: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (q.page-1)*q.pageSize, take: q.pageSize }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
  });
  app.post('/service-cases', { preHandler: [requirePerm('cases:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = serviceCaseCreateSchema.parse(req.body);
    if (body.propertyId) {
      const prop = await prisma.property.findUnique({ where: { id: body.propertyId } });
      if (!prop) return reply.code(400).send({ error: 'INVALID_REFERENCE', message: 'Objekt nicht gefunden.' });
      if (prop.customerId !== body.customerId) return reply.code(400).send({ error: 'RELATIONSHIP_MISMATCH', message: 'Objekt gehört nicht zum gewählten Kunden.' });
    }
    if (body.assetId) {
      const asset = await prisma.asset.findUnique({ where: { id: body.assetId } });
      if (!asset) return reply.code(400).send({ error: 'INVALID_REFERENCE', message: 'Anlage nicht gefunden.' });
      if (body.propertyId && asset.propertyId !== body.propertyId) return reply.code(400).send({ error: 'RELATIONSHIP_MISMATCH', message: 'Anlage gehört nicht zum gewählten Objekt.' });
      if (!body.propertyId) return reply.code(400).send({ error: 'RELATIONSHIP_MISMATCH', message: 'Anlage kann nur mit zugehörigem Objekt angegeben werden.' });
    }
    const created = await prisma.serviceCase.create({ data: body });
    await audit('service_case.created', 'service_case', created.id, req.user?.sub, { priority: created.priority, source: created.source });
    return created;
  });

  app.patch('/service-cases/:id', { preHandler: [requirePerm('cases:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    // Explicit allowlist only; relations/workflow/approval/order state cannot be changed here.
    const body = z.object({
      title: z.string().min(1).optional(),
      description: z.string().min(1).optional(),
      priority: z.enum(['LOW','NORMAL','HIGH','EMERGENCY']).optional(),
      source: z.enum(['PHONE','EMAIL','MANUAL','WHATSAPP','PORTAL']).optional(),
      status: z.enum(['OPEN','IN_PROGRESS','DONE','CANCELLED']).optional(),
      expectedUpdatedAt: z.string().datetime(),
    }).parse(req.body);
    const id = (req.params as any).id;
    const existing = await prisma.serviceCase.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    if (existing.updatedAt.toISOString() !== body.expectedUpdatedAt) {
      return reply.code(409).send({ error: 'VERSION_CONFLICT', message: 'Servicefall wurde inzwischen geändert. Bitte neu laden und Änderung erneut anwenden.' });
    }

    const data: any = {};
    for (const k of ['title','description','priority','source','status'] as const) {
      if (body[k] !== undefined) data[k] = body[k];
    }
    if (Object.keys(data).length === 0) return reply.code(400).send({ error: 'NO_CHANGES' });

    // Status transition contract (conservative; no invented business rules):
    // - Allowed manual: OPEN<->IN_PROGRESS, OPEN->CANCELLED, IN_PROGRESS->CANCELLED.
    // - DONE via generic PATCH blocked (unclear/needs explicit business operation) => open decision.
    // - Any status change blocked when an active/non-terminal workflow instance exists (DRAFT/READY/RUNNING/WAITING_APPROVAL),
    //   to avoid bypassing approval/finalization/cancellation by mere status change.
    if (data.status && data.status !== existing.status) {
      const allowed = new Set(['OPEN->IN_PROGRESS','IN_PROGRESS->OPEN','OPEN->CANCELLED','IN_PROGRESS->CANCELLED']);
      const key = `${existing.status}->${data.status}`;
      if (data.status === 'DONE') {
        return reply.code(409).send({ error: 'STATUS_TRANSITION_NOT_ALLOWED', message: 'Status DONE kann nicht über generisches PATCH gesetzt werden (offene fachliche Entscheidung/kein Finalisierungs-Bypass).' });
      }
      if (!allowed.has(key)) {
        return reply.code(409).send({ error: 'STATUS_TRANSITION_NOT_ALLOWED', message: `Statuswechsel ${key} ist nicht zulässig.` });
      }
      const activeWorkflow = await prisma.workflowInstance.findFirst({ where: { businessKey: id, status: { in: ['DRAFT','READY','RUNNING','WAITING_APPROVAL'] } }, select: { id: true, status: true } });
      if (activeWorkflow) {
        return reply.code(409).send({ error: 'STATUS_TRANSITION_BLOCKED_BY_WORKFLOW', message: `Statusänderung nicht möglich: aktiver Workflow (${activeWorkflow.status}). Freigabe/Finalisierung/Abbruch nicht über Status-PATCH umgehen.` });
      }
    }

    // Atomic version+state guard. Workflow snapshot safety: workflow stores draft/approval payload at start;
    // editing these case fields does not retroactively change running/completed workflow snapshots.
    const claimed = await prisma.$transaction(async (tx) => {
      if (data.status && data.status !== existing.status) {
        const activeWorkflow = await tx.workflowInstance.findFirst({ where: { businessKey: id, status: { in: ['DRAFT','READY','RUNNING','WAITING_APPROVAL'] } }, select: { id: true } });
        if (activeWorkflow) throw Object.assign(new Error('STATUS_TRANSITION_BLOCKED_BY_WORKFLOW'), { statusCode: 409, code: 'STATUS_TRANSITION_BLOCKED_BY_WORKFLOW' });
      }
      return tx.serviceCase.updateMany({ where: { id, updatedAt: existing.updatedAt, status: existing.status }, data });
    });
    if (claimed.count !== 1) {
      return reply.code(409).send({ error: 'VERSION_CONFLICT', message: 'Servicefall wurde inzwischen geändert. Bitte neu laden und Änderung erneut anwenden.' });
    }
    const updated = await prisma.serviceCase.findUniqueOrThrow({ where: { id }, include: { customer: true, property: true, asset: true } });
    await audit('service_case.updated', 'service_case', id, req.user?.sub, { changedFields: Object.keys(data) });
    return updated;
  });

  function canReadAllWorkOrders(role: Role) { return role !== 'MONTEUR'; }
  function isMonteurRole(role: Role) { return role === 'MONTEUR'; }
  function workOrderInclude() {
    return {
      serviceCase: { include: { customer: true, property: true, asset: true } },
      assignedUser: { select: { id: true, displayName: true, role: { select: { name: true } } } },
      appointments: { orderBy: { startAt: 'asc' as const } },
      report: {
        include: {
          submittedBy: { select: { id: true, displayName: true } },
          reviewedBy: { select: { id: true, displayName: true } },
          revisions: {
            orderBy: { revisionNo: 'desc' as const },
            include: {
              submittedBy: { select: { id: true, displayName: true } },
              reviewedBy: { select: { id: true, displayName: true } },
            },
          },
        },
      },
    };
  }
  function validateReportTimes(input: { startedAt?: string | null; endedAt?: string | null; durationMinutes?: number | null }) {
    const startedAt = input.startedAt ? new Date(input.startedAt) : null;
    const endedAt = input.endedAt ? new Date(input.endedAt) : null;
    if (input.startedAt && Number.isNaN(startedAt!.getTime())) throw Object.assign(new Error('INVALID_TIME'), { statusCode: 400, code: 'INVALID_TIME' });
    if (input.endedAt && Number.isNaN(endedAt!.getTime())) throw Object.assign(new Error('INVALID_TIME'), { statusCode: 400, code: 'INVALID_TIME' });
    if (startedAt && endedAt && endedAt.getTime() < startedAt.getTime()) throw Object.assign(new Error('INVALID_TIME_RANGE'), { statusCode: 400, code: 'INVALID_TIME_RANGE' });
    if (input.durationMinutes != null && (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 0 || input.durationMinutes > 24*60)) {
      throw Object.assign(new Error('INVALID_DURATION'), { statusCode: 400, code: 'INVALID_DURATION' });
    }
    // if both start/end given, durationMinutes (if provided) must not contradict gross span by more than 24h cap sanity; we allow mismatch? better reject obvious contradiction
    if (startedAt && endedAt && input.durationMinutes != null) {
      const spanMinutes = Math.round((endedAt.getTime() - startedAt.getTime()) / 60000);
      // allow duration <= span (breaks possible) but not duration > span
      if (input.durationMinutes > spanMinutes) throw Object.assign(new Error('INVALID_TIME_RANGE'), { statusCode: 400, code: 'INVALID_TIME_RANGE' });
    }
    return { startedAt, endedAt };
  }

  app.get('/work-orders', { preHandler: [requirePerm('workorders:read' as Permission)] }, async (req: AuthedRequest) => {
    const role = req.user!.role;
    const where = canReadAllWorkOrders(role) ? {} : { assignedUserId: req.user!.sub };
    const items = await prisma.workOrder.findMany({
      where,
      include: workOrderInclude(),
      orderBy: { createdAt: 'desc' },
    });
    return { items };
  });

  app.get('/work-orders/:id', { preHandler: [requirePerm('workorders:read' as Permission)] }, async (req: AuthedRequest, reply) => {
    const id = (req.params as any).id;
    const wo = await prisma.workOrder.findUnique({ where: { id }, include: workOrderInclude() });
    if (!wo) return reply.code(404).send({ error: 'NOT_FOUND' });
    // object-level authorization: MONTEUR only own assigned order
    if (!canReadAllWorkOrders(req.user!.role) && wo.assignedUserId !== req.user!.sub) {
      return reply.code(404).send({ error: 'NOT_FOUND' }); // no existence leak
    }
    return wo;
  });

  app.post('/work-orders', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = workOrderCreateSchema.parse(req.body);
    if (body.assignedUserId) {
      const assignee = await prisma.user.findUnique({ where: { id: body.assignedUserId }, include: { role: true } });
      if (!assignee || assignee.status !== 'ACTIVE' || assignee.role.name !== 'MONTEUR') {
        return reply.code(400).send({ error: 'INVALID_ASSIGNEE', message: 'Zuweisung nur an aktiven Monteur möglich.' });
      }
    }
    const created = await prisma.workOrder.create({ data: body, include: workOrderInclude() });
    await audit('work_order.created', 'work_order', created.id, req.user?.sub, { assignedUserId: created.assignedUserId, status: created.status });
    return created;
  });

  app.patch('/work-orders/:id', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = workOrderPatchSchema.parse(req.body);
    const id = (req.params as any).id;
    const existing = await prisma.workOrder.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'NOT_FOUND' });
    if (existing.updatedAt.toISOString() !== body.expectedUpdatedAt) {
      return reply.code(409).send({ error: 'VERSION_CONFLICT', message: 'Arbeitsauftrag wurde inzwischen geändert. Bitte neu laden.' });
    }
    const data: any = {};
    if (body.assignedUserId !== undefined) {
      if (body.assignedUserId === null) {
        data.assignedUserId = null;
      } else {
        const assignee = await prisma.user.findUnique({ where: { id: body.assignedUserId }, include: { role: true } });
        if (!assignee || assignee.status !== 'ACTIVE' || assignee.role.name !== 'MONTEUR') {
          return reply.code(400).send({ error: 'INVALID_ASSIGNEE', message: 'Zuweisung nur an aktiven Monteur möglich.' });
        }
        data.assignedUserId = body.assignedUserId;
      }
    }
    if (body.status !== undefined) data.status = body.status;
    if (body.summary !== undefined) data.summary = body.summary;
    if (Object.keys(data).length === 0) return reply.code(400).send({ error: 'NO_CHANGES' });

    // If report already submitted, do not allow changing assignment silently? allow office admin corrections except report content; assignment/status changes are operational.
    const claimed = await prisma.workOrder.updateMany({ where: { id, updatedAt: existing.updatedAt }, data });
    if (claimed.count !== 1) return reply.code(409).send({ error: 'VERSION_CONFLICT', message: 'Arbeitsauftrag wurde inzwischen geändert. Bitte neu laden.' });
    const updated = await prisma.workOrder.findUniqueOrThrow({ where: { id }, include: workOrderInclude() });
    await audit('work_order.updated', 'work_order', id, req.user?.sub, { changedFields: Object.keys(data) });
    return updated;
  });

  // Assignable users for office (minimal fields, no secrets). 
  app.get('/users/assignable', { preHandler: [requirePerm('workorders:write' as Permission)] }, async () => {
    const items = await prisma.user.findMany({
      where: { status: 'ACTIVE', role: { name: 'MONTEUR' } },
      select: { id: true, displayName: true, email: true, role: { select: { name: true } } },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
    });
    return { items };
  });

  // --- Monteur field flow (online only) ---
  // Limited status action for assigned Monteur (object-level authz). No office-wide workorders:write required.
  app.post('/work-orders/:id/start', { preHandler: [requireAuth] }, async (req: AuthedRequest, reply) => {
    if (req.user!.role !== 'MONTEUR') return reply.code(403).send({ error: 'FORBIDDEN' });
    const id = (req.params as any).id;
    const body = z.object({ expectedUpdatedAt: z.string().datetime() }).parse(req.body);
    const wo = await prisma.workOrder.findUnique({ where: { id } });
    if (!wo || wo.assignedUserId !== req.user!.sub) return reply.code(404).send({ error: 'NOT_FOUND' });
    if (wo.status !== 'PLANNED') return reply.code(409).send({ error: 'INVALID_STATUS_TRANSITION', message: 'Nur PLANNED → IN_PROGRESS erlaubt.' });
    if (wo.updatedAt.toISOString() !== body.expectedUpdatedAt) return reply.code(409).send({ error: 'VERSION_CONFLICT', message: 'Arbeitsauftrag wurde inzwischen geändert. Bitte neu laden.' });
    const claimed = await prisma.workOrder.updateMany({ where: { id, assignedUserId: req.user!.sub, status: 'PLANNED', updatedAt: wo.updatedAt }, data: { status: 'IN_PROGRESS' } });
    if (claimed.count !== 1) return reply.code(409).send({ error: 'VERSION_CONFLICT', message: 'Arbeitsauftrag wurde inzwischen geändert. Bitte neu laden.' });
    await audit('work_order.started', 'work_order', id, req.user?.sub, { from: 'PLANNED', to: 'IN_PROGRESS' });
    return prisma.workOrder.findUniqueOrThrow({ where: { id }, include: workOrderInclude() });
  });

  // STOP contract: workflow kill-switch blocks workflow engine actions (start/approve/finalize/job-claim).
  // Report draft/save/submit and work-order assignment/status are field operations and are NOT blocked by the
  // workflow kill-switch; they do not mutate workflow instances/approvals. This is explicit to avoid unintended bypass.

  async function loadOwnedWorkOrderForMonteur(workOrderId: string, userId: string) {
    const wo = await prisma.workOrder.findUnique({ where: { id: workOrderId }, include: workOrderInclude() });
    if (!wo) return { error: 'NOT_FOUND' as const, wo: null };
    if (wo.assignedUserId !== userId) return { error: 'NOT_FOUND' as const, wo: null }; // no existence leak
    return { error: null as null, wo };
  }

  function reviewStatusLabel(status: string | null | undefined) {
    const map: Record<string,string> = {
      NONE: 'Kein Prüfstatus',
      PENDING_OFFICE_REVIEW: 'Zur Büroprüfung',
      CORRECTION_REQUESTED: 'Korrektur angefordert',
      INTERNALLY_REVIEWED: 'Intern geprüft',
    };
    return map[String(status || '')] || String(status || '—');
  }

  app.put('/work-orders/:id/report/draft', { preHandler: [requireAuth] }, async (req: AuthedRequest, reply) => {
    if (req.user!.role !== 'MONTEUR') return reply.code(403).send({ error: 'FORBIDDEN' });
    const id = (req.params as any).id;
    const body = workOrderReportDraftSchema.parse(req.body);
    const { startedAt, endedAt } = validateReportTimes(body);

    const result = await prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findUnique({ where: { id }, include: { report: true } });
      if (!wo || wo.assignedUserId !== req.user!.sub) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      // Serialize with reassignment: lock WO row so old assignee cannot mutate after concurrent reassignment.
      await tx.$queryRaw`SELECT id FROM "WorkOrder" WHERE id = ${id} FOR UPDATE`;
      const woLocked = await tx.workOrder.findUnique({ where: { id } });
      if (!woLocked || woLocked.assignedUserId !== req.user!.sub) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      if (woLocked.status === 'CANCELLED') throw Object.assign(new Error('WORK_ORDER_CANCELLED'), { statusCode: 409, code: 'WORK_ORDER_CANCELLED' });

      const existing = wo.report;
      if (existing && existing.status === 'SUBMITTED' && existing.reviewStatus === 'PENDING_OFFICE_REVIEW') {
        throw Object.assign(new Error('REPORT_ALREADY_SUBMITTED'), { statusCode: 409, code: 'REPORT_ALREADY_SUBMITTED', message: 'Bericht wurde bereits übergeben und wartet auf Büroprüfung. Keine stille Änderung.' });
      }
      if (existing && existing.status === 'SUBMITTED' && existing.reviewStatus === 'INTERNALLY_REVIEWED') {
        throw Object.assign(new Error('REPORT_ALREADY_REVIEWED'), { statusCode: 409, code: 'REPORT_ALREADY_REVIEWED', message: 'Bericht wurde intern geprüft. Korrektur nur über expliziten Büroprozess.' });
      }

      const now = new Date();
      if (existing) {
        if (!body.expectedUpdatedAt) throw Object.assign(new Error('EXPECTED_UPDATED_AT_REQUIRED'), { statusCode: 400, code: 'EXPECTED_UPDATED_AT_REQUIRED' });
        if (existing.updatedAt.toISOString() !== body.expectedUpdatedAt) {
          throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT', message: 'Bericht wurde inzwischen geändert. Bitte neu laden.' });
        }
        // correction requested: allow moving container back to editable draft while preserving submitted revision history
        const allowedCurrentStatuses = ['DRAFT'];
        const isCorrection = existing.status === 'SUBMITTED' && existing.reviewStatus === 'CORRECTION_REQUESTED';
        if (!allowedCurrentStatuses.includes(existing.status) && !isCorrection) {
          throw Object.assign(new Error('REPORT_NOT_EDITABLE'), { statusCode: 409, code: 'REPORT_NOT_EDITABLE' });
        }
        const claimed = await tx.workOrderReport.updateMany({
          where: { id: existing.id, updatedAt: existing.updatedAt, status: existing.status, reviewStatus: existing.reviewStatus },
          data: {
            workDone: body.workDone,
            startedAt,
            endedAt,
            durationMinutes: body.durationMinutes ?? null,
            openIssues: body.openIssues ?? null,
            status: 'DRAFT',
            // keep reviewStatus CORRECTION_REQUESTED as context until resubmitted? we keep it visible
            reviewStatus: isCorrection ? 'CORRECTION_REQUESTED' : existing.reviewStatus,
          },
        });
        if (claimed.count !== 1) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT' });
        const updated = await tx.workOrderReport.findUniqueOrThrow({ where: { id: existing.id } });
        await tx.auditLog.create({ data: { actorId: req.user!.sub, action: 'work_order_report.draft_saved', entity: 'work_order_report', entityId: updated.id, meta: { workOrderId: id, correctionFlow: isCorrection } as any } });
        return updated;
      }

      const created = await tx.workOrderReport.create({
        data: {
          workOrderId: id,
          status: 'DRAFT',
          reviewStatus: 'NONE',
          workDone: body.workDone,
          startedAt,
          endedAt,
          durationMinutes: body.durationMinutes ?? null,
          openIssues: body.openIssues ?? null,
          currentRevisionNo: 0,
        },
      });
      await tx.auditLog.create({ data: { actorId: req.user!.sub, action: 'work_order_report.draft_saved', entity: 'work_order_report', entityId: created.id, meta: { workOrderId: id, correctionFlow: false } as any } });
      return created;
    });

    return prisma.workOrderReport.findUniqueOrThrow({ where: { id: result.id }, include: { submittedBy: { select: { id: true, displayName: true } }, reviewedBy: { select: { id: true, displayName: true } }, revisions: { orderBy: { revisionNo: 'desc' }, include: { submittedBy: { select: { id:true, displayName:true } }, reviewedBy: { select: { id:true, displayName:true } } } } } });
  });

  app.post('/work-orders/:id/report/submit', { preHandler: [requireAuth] }, async (req: AuthedRequest, reply) => {
    if (req.user!.role !== 'MONTEUR') return reply.code(403).send({ error: 'FORBIDDEN' });
    const id = (req.params as any).id;
    const body = workOrderReportSubmitSchema.parse(req.body);
    const { startedAt, endedAt } = validateReportTimes(body);

    const submitOnce = async () => prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findUnique({ where: { id }, include: { report: { include: { revisions: true } } } });
      if (!wo || wo.assignedUserId !== req.user!.sub) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      // Serialize with reassignment: lock WO row so old assignee cannot mutate after concurrent reassignment.
      await tx.$queryRaw`SELECT id FROM "WorkOrder" WHERE id = ${id} FOR UPDATE`;
      const woLocked = await tx.workOrder.findUnique({ where: { id } });
      if (!woLocked || woLocked.assignedUserId !== req.user!.sub) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      if (woLocked.status === 'CANCELLED') throw Object.assign(new Error('WORK_ORDER_CANCELLED'), { statusCode: 409, code: 'WORK_ORDER_CANCELLED' });
      const woState = woLocked;

      const existing = wo.report;
      // Idempotent: already submitted and awaiting review/reviewed => return existing without duplicate side effects.
      if (existing && existing.status === 'SUBMITTED' && (existing.reviewStatus === 'PENDING_OFFICE_REVIEW' || existing.reviewStatus === 'INTERNALLY_REVIEWED')) {
        return { report: existing, idempotent: true };
      }

      const now = new Date();
      let report;
      const isCorrectionResubmit = !!existing && existing.status === 'DRAFT' && existing.reviewStatus === 'CORRECTION_REQUESTED';
      const isFreshDraft = !!existing && existing.status === 'DRAFT' && existing.reviewStatus !== 'CORRECTION_REQUESTED';
      const isFirstDirectSubmit = !existing;

      if (existing && (isCorrectionResubmit || isFreshDraft)) {
        if (!body.expectedUpdatedAt) throw Object.assign(new Error('EXPECTED_UPDATED_AT_REQUIRED'), { statusCode: 400, code: 'EXPECTED_UPDATED_AT_REQUIRED' });
        if (existing.updatedAt.toISOString() !== body.expectedUpdatedAt) {
          throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT', message: 'Bericht wurde inzwischen geändert. Bitte neu laden.' });
        }
        const nextRev = (existing.currentRevisionNo || 0) + 1;
        // optimistic guard on container
        const claimed = await tx.workOrderReport.updateMany({
          where: { id: existing.id, workOrderId: id, status: 'DRAFT', updatedAt: existing.updatedAt, reviewStatus: existing.reviewStatus },
          data: {
            workDone: body.workDone,
            startedAt,
            endedAt,
            durationMinutes: body.durationMinutes ?? null,
            openIssues: body.openIssues ?? null,
            status: 'SUBMITTED',
            submittedAt: now,
            submittedByUserId: req.user!.sub,
            reviewStatus: 'PENDING_OFFICE_REVIEW',
            reviewReason: null,
            reviewedAt: null,
            reviewedByUserId: null,
            currentRevisionNo: nextRev,
          },
        });
        if (claimed.count !== 1) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT' });
        report = await tx.workOrderReport.findUniqueOrThrow({ where: { id: existing.id } });
        // immutable submitted revision snapshot
        await tx.workOrderReportRevision.create({
          data: {
            workOrderId: id,
            reportId: report.id,
            revisionNo: nextRev,
            status: 'SUBMITTED',
            workDone: body.workDone,
            startedAt,
            endedAt,
            durationMinutes: body.durationMinutes ?? null,
            openIssues: body.openIssues ?? null,
            submittedAt: now,
            submittedByUserId: req.user!.sub,
            reviewStatus: 'PENDING_OFFICE_REVIEW',
          },
        });
      } else if (isFirstDirectSubmit) {
        // create container as submitted directly (explicit submit action) - unique(workOrderId) protects duplicates
        report = await tx.workOrderReport.create({
          data: {
            workOrderId: id,
            status: 'SUBMITTED',
            reviewStatus: 'PENDING_OFFICE_REVIEW',
            workDone: body.workDone,
            startedAt,
            endedAt,
            durationMinutes: body.durationMinutes ?? null,
            openIssues: body.openIssues ?? null,
            submittedAt: now,
            submittedByUserId: req.user!.sub,
            currentRevisionNo: 1,
          },
        });
        await tx.workOrderReportRevision.create({
          data: {
            workOrderId: id,
            reportId: report.id,
            revisionNo: 1,
            status: 'SUBMITTED',
            workDone: body.workDone,
            startedAt,
            endedAt,
            durationMinutes: body.durationMinutes ?? null,
            openIssues: body.openIssues ?? null,
            submittedAt: now,
            submittedByUserId: req.user!.sub,
            reviewStatus: 'PENDING_OFFICE_REVIEW',
          },
        });
      } else {
        // existing SUBMITTED but CORRECTION_REQUESTED should have gone to draft first; block ambiguous direct submit
        if (existing && existing.status === 'SUBMITTED' && existing.reviewStatus === 'CORRECTION_REQUESTED') {
          throw Object.assign(new Error('CORRECTION_DRAFT_REQUIRED'), { statusCode: 409, code: 'CORRECTION_DRAFT_REQUIRED', message: 'Korrektur wurde angefordert: bitte zuerst Entwurf speichern, dann erneut übergeben.' });
        }
        throw Object.assign(new Error('REPORT_NOT_SUBMITTABLE'), { statusCode: 409, code: 'REPORT_NOT_SUBMITTABLE' });
      }

      // Associated status/audit change atomically: mark work order DONE (field feedback received / work completed by technician).
      // This does NOT close the service case and is NOT a customer acceptance/invoicing.
      if (woState.status === 'PLANNED' || woState.status === 'IN_PROGRESS') {
        await tx.workOrder.update({ where: { id }, data: { status: 'DONE' } });
      }

      await tx.auditLog.create({
        data: {
          actorId: req.user!.sub,
          action: isCorrectionResubmit ? 'work_order_report.resubmitted' : 'work_order_report.submitted',
          entity: 'work_order_report',
          entityId: report.id,
          meta: { workOrderId: id, revisionNo: report.currentRevisionNo, reviewStatus: 'PENDING_OFFICE_REVIEW', workOrderStatusAfter: (woState.status === 'PLANNED' || woState.status === 'IN_PROGRESS') ? 'DONE' : woState.status } as any,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user!.sub,
          action: 'work_order.feedback_received',
          entity: 'work_order',
          entityId: id,
          meta: { reportId: report.id, revisionNo: report.currentRevisionNo } as any,
        },
      });

      return { report, idempotent: false };
    });

    let result;
    try {
      result = await submitOnce();
    } catch (e: any) {
      // Unique-race / serialization: if another submit already won, return submitted report idempotently.
      if (e?.code === 'P2002' || e?.code === 'P2034') {
        const existing = await prisma.workOrderReport.findUnique({ where: { workOrderId: id } });
        if (existing?.status === 'SUBMITTED' && (existing.reviewStatus === 'PENDING_OFFICE_REVIEW' || existing.reviewStatus === 'INTERNALLY_REVIEWED')) {
          result = { report: existing, idempotent: true };
        } else if (e?.code === 'P2034') {
          result = await submitOnce();
        } else {
          throw e;
        }
      } else {
        throw e;
      }
    }

    const full = await prisma.workOrderReport.findUniqueOrThrow({ where: { id: result.report.id }, include: { submittedBy: { select: { id: true, displayName: true } }, reviewedBy: { select: { id: true, displayName: true } }, revisions: { orderBy: { revisionNo: 'desc' }, include: { submittedBy: { select: { id:true, displayName:true } }, reviewedBy: { select: { id:true, displayName:true } } } } } });
    return { ...full, idempotent: result.idempotent };
  });

  // Office review decision (internally reviewed / correction requested). No customer acceptance, no invoice approval.
  app.post('/work-orders/:id/report/review', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const id = (req.params as any).id;
    const body = z.object({
      decision: z.enum(['INTERNALLY_REVIEWED', 'CORRECTION_REQUESTED']),
      reason: z.string().trim().max(2000).optional(),
      expectedUpdatedAt: z.string().datetime(),
      expectedRevisionNo: z.number().int().positive(),
    }).parse(req.body);
    if (body.decision === 'CORRECTION_REQUESTED' && !body.reason) {
      return reply.code(400).send({ error: 'REASON_REQUIRED', message: 'Bei Rückgabe zur Korrektur ist eine Begründung erforderlich.' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findUnique({ where: { id }, include: { report: true } });
      if (!wo || !wo.report) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      const report = wo.report;
      if (report.status !== 'SUBMITTED' || report.reviewStatus !== 'PENDING_OFFICE_REVIEW') {
        throw Object.assign(new Error('INVALID_REVIEW_STATE'), { statusCode: 409, code: 'INVALID_REVIEW_STATE', message: `Bericht ist nicht zur Büroprüfung offen (Status: ${report.status}/${report.reviewStatus}).` });
      }
      if (report.updatedAt.toISOString() !== body.expectedUpdatedAt || report.currentRevisionNo !== body.expectedRevisionNo) {
        throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT', message: 'Bericht wurde inzwischen geändert. Bitte neu laden.' });
      }

      const now = new Date();
      const claimed = await tx.workOrderReport.updateMany({
        where: { id: report.id, updatedAt: report.updatedAt, status: 'SUBMITTED', reviewStatus: 'PENDING_OFFICE_REVIEW', currentRevisionNo: body.expectedRevisionNo },
        data: {
          reviewStatus: body.decision,
          reviewReason: body.decision === 'CORRECTION_REQUESTED' ? body.reason : (body.reason ?? null),
          reviewedAt: now,
          reviewedByUserId: req.user!.sub,
        },
      });
      if (claimed.count !== 1) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT' });

      // Update immutable revision's review metadata (no content overwrite)
      await tx.workOrderReportRevision.updateMany({
        where: { reportId: report.id, revisionNo: body.expectedRevisionNo, status: 'SUBMITTED' },
        data: {
          reviewStatus: body.decision,
          reviewReason: body.decision === 'CORRECTION_REQUESTED' ? body.reason : (body.reason ?? null),
          reviewedAt: now,
          reviewedByUserId: req.user!.sub,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: req.user!.sub,
          action: body.decision === 'INTERNALLY_REVIEWED' ? 'work_order_report.reviewed_internal' : 'work_order_report.correction_requested',
          entity: 'work_order_report',
          entityId: report.id,
          meta: { workOrderId: id, revisionNo: body.expectedRevisionNo, decision: body.decision, hasReason: !!body.reason } as any, // no full report text
        },
      });

      return tx.workOrderReport.findUniqueOrThrow({ where: { id: report.id } });
    });

    return prisma.workOrderReport.findUniqueOrThrow({ where: { id: result.id }, include: { submittedBy: { select: { id: true, displayName: true } }, reviewedBy: { select: { id: true, displayName: true } }, revisions: { orderBy: { revisionNo: 'desc' }, include: { submittedBy: { select: { id:true, displayName:true } }, reviewedBy: { select: { id:true, displayName:true } } } } } });
  });

  app.get('/appointments', { preHandler: [requirePerm('appointments:read' as Permission)] }, async (req: AuthedRequest) => {
    const role = req.user!.role;
    const where = role === 'MONTEUR' ? { workOrder: { assignedUserId: req.user!.sub } } : {};
    return { items: await prisma.appointment.findMany({ where, include: { workOrder: true }, orderBy: { startAt: 'asc' } }) };
  });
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

  // Dashboard metrics (aggregated, no list-pagination totals). Returns null per metric when not permitted.
  app.get('/dashboard/metrics', { preHandler: [requireAuth] }, async (req: AuthedRequest) => {
    const role = req.user!.role;
    const can = (p: Permission) => hasPermission(role, p);
    const now = new Date();
    const in7d = new Date(now.getTime() + 7*24*3600*1000);

    const [openCases, pendingApprovals, openWorkOrders, upcomingAppointments] = await Promise.all([
      can('cases:read' as Permission) ? prisma.serviceCase.count({ where: { status: { in: ['OPEN','IN_PROGRESS'] } } }) : Promise.resolve(null),
      can('workorders:read' as Permission) ? prisma.approvalRequest.count({ where: { status: 'PENDING' } }) : Promise.resolve(null),
      can('workorders:read' as Permission) ? prisma.workOrder.count({ where: { status: { in: ['PLANNED','IN_PROGRESS'] } } }) : Promise.resolve(null),
      can('appointments:read' as Permission) ? prisma.appointment.count({ where: { status: { in: ['PROPOSED','CONFIRMED'] }, startAt: { gte: now, lte: in7d } } }) : Promise.resolve(null),
    ]);

    return {
      asOf: now.toISOString(),
      metrics: {
        openServiceCases: { value: openCases, definition: 'Servicefälle mit Status OPEN oder IN_PROGRESS', permission: 'cases:read' },
        pendingApprovals: { value: pendingApprovals, definition: 'Freigaben mit Status PENDING', permission: 'workorders:read' },
        openWorkOrders: { value: openWorkOrders, definition: 'Arbeitsaufträge mit Status PLANNED oder IN_PROGRESS', permission: 'workorders:read' },
        upcomingAppointments: { value: upcomingAppointments, definition: 'Termine PROPOSED/CONFIRMED mit Start in den nächsten 7 Tagen', permission: 'appointments:read', windowDays: 7 },
      }
    };
  });

  // --- Quote Drafts (MAAS-QUOTE-DRAFT-001) internal only, no send/invoice/acceptance ---

  function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
    // round half up for non-negative values
    if (denominator === 0n) throw Object.assign(new Error('INVALID_NUMBER'), { statusCode: 400, code: 'INVALID_NUMBER' });
    if (numerator < 0n) return -roundHalfUpDiv(-numerator, denominator);
    return (numerator + denominator / 2n) / denominator;
  }
  function parseDecimalToScaled(value: string, scale: number, field: string): bigint {
    const s = String(value).trim();
    if (!/^-?\d+(\.\d+)?$/.test(s)) throw Object.assign(new Error('INVALID_NUMBER'), { statusCode: 400, code: 'INVALID_NUMBER', message: `${field} ungültig.` });
    const neg = s.startsWith('-');
    const abs = neg ? s.slice(1) : s;
    const [i, f=''] = abs.split('.');
    if (f.length > scale) throw Object.assign(new Error('INVALID_PRECISION'), { statusCode: 400, code: 'INVALID_PRECISION', message: `${field} hat zu viele Nachkommastellen (max ${scale}).` });
    const scaled = BigInt(i + f.padEnd(scale, '0'));
    return neg ? -scaled : scaled;
  }
  function decimalToString(value: any, scale: number): string {
    // Prisma Decimal may come as object/string/number
    const s = typeof value === 'string' ? value : (value?.toString?.() ?? String(value));
    const n = Number(s);
    if (!Number.isFinite(n)) return s;
    return n.toFixed(scale);
  }
  function calcQuoteLines(lines: Array<any>) {
    if (lines.length > 200) throw Object.assign(new Error('TOO_MANY_LINES'), { statusCode: 400, code: 'TOO_MANY_LINES' });
    const normalized = lines.map((l: any, idx: number) => {
      const type = l.type;
      if (!['LABOR','MATERIAL','FREETEXT'].includes(type)) throw Object.assign(new Error('INVALID_LINE_TYPE'), { statusCode: 400, code: 'INVALID_LINE_TYPE' });
      const description = String(l.description ?? '').trim();
      if (!description) throw Object.assign(new Error('INVALID_LINE'), { statusCode: 400, code: 'INVALID_LINE', message: 'Positionsbeschreibung fehlt.' });
      const unit = String(l.unit ?? '').trim() || 'Stk';
      if (unit.length > 30) throw Object.assign(new Error('INVALID_LINE'), { statusCode: 400, code: 'INVALID_LINE' });
      const qtyMilli = parseDecimalToScaled(String(l.quantity ?? ''), 3, 'Menge'); // scale 3
      const taxMilli = parseDecimalToScaled(String(l.taxRatePercent ?? ''), 2, 'Steuersatz'); // scale 2 => percent*100, but we want milli? easier percent*100 as int
      // qtyMilli is quantity*1000
      // taxRatePercent scale2 means value*100 (e.g. 19.00 => 1900)
      if (qtyMilli <= 0n || qtyMilli > 1000000000n) throw Object.assign(new Error('INVALID_QUANTITY'), { statusCode: 400, code: 'INVALID_QUANTITY', message: 'Menge muss > 0 sein.' });
      const unitPriceCents = Number(l.unitPriceCents);
      if (!Number.isInteger(unitPriceCents) || unitPriceCents < 0 || unitPriceCents > 100000000) {
        throw Object.assign(new Error('INVALID_PRICE'), { statusCode: 400, code: 'INVALID_PRICE', message: 'Einzelpreis ungültig.' });
      }
      if (taxMilli < 0n || taxMilli > 10000n) throw Object.assign(new Error('INVALID_TAX_RATE'), { statusCode: 400, code: 'INVALID_TAX_RATE' }); // 0..100.00%
      // Calculation contract (server-authoritative, integer arithmetic only):
      // quantityMilli = quantity * 1000 (3 decimals)
      // taxRatePercentScaled = taxRatePercent * 100 (2 decimals)
      // lineNetCents = roundHalfUp(unitPriceCents * quantityMilli / 1000)
      // lineTaxCents = roundHalfUp(lineNetCents * taxRatePercentScaled / 10000)
      // lineGrossCents = lineNetCents + lineTaxCents
      // totals = sum of line amounts; tax breakdown grouped by taxRatePercent
      const net = roundHalfUpDiv(BigInt(unitPriceCents) * qtyMilli, 1000n);
      const tax = roundHalfUpDiv(net * taxMilli, 10000n);
      const gross = net + tax;
      if (net > 2147483647n || tax > 2147483647n || gross > 2147483647n) throw Object.assign(new Error('AMOUNT_TOO_LARGE'), { statusCode: 400, code: 'AMOUNT_TOO_LARGE' });
      return {
        sortOrder: idx,
        type,
        description,
        quantity: (Number(qtyMilli) / 1000).toFixed(3),
        unit,
        unitPriceCents,
        taxRatePercent: (Number(taxMilli) / 100).toFixed(2),
        materialId: l.materialId || null,
        lineNetCents: Number(net),
        lineTaxCents: Number(tax),
        lineGrossCents: Number(gross),
      };
    });

    const byRate = new Map<string, { taxRatePercent: string; netCents: number; taxCents: number; grossCents: number }>();
    let netTotalCents = 0, taxTotalCents = 0, grossTotalCents = 0;
    for (const l of normalized) {
      netTotalCents += l.lineNetCents;
      taxTotalCents += l.lineTaxCents;
      grossTotalCents += l.lineGrossCents;
      const k = l.taxRatePercent;
      const cur = byRate.get(k) || { taxRatePercent: k, netCents: 0, taxCents: 0, grossCents: 0 };
      cur.netCents += l.lineNetCents; cur.taxCents += l.lineTaxCents; cur.grossCents += l.lineGrossCents;
      byRate.set(k, cur);
    }
    const taxBreakdown = Array.from(byRate.values()).sort((a,b)=>a.taxRatePercent.localeCompare(b.taxRatePercent));
    return { normalized, netTotalCents, taxTotalCents, grossTotalCents, taxBreakdown };
  }

  const quoteLineSchema = z.object({
    type: z.enum(['LABOR','MATERIAL','FREETEXT']),
    description: z.string().trim().min(1).max(500),
    quantity: z.union([z.string(), z.number()]).transform(v=>String(v)),
    unit: z.string().trim().min(1).max(30).default('Stk'),
    unitPriceCents: z.number().int().min(0).max(100000000),
    taxRatePercent: z.union([z.string(), z.number()]).transform(v=>String(v)),
    materialId: z.string().uuid().nullable().optional(),
  });
  const quoteWriteSchema = z.object({
    customerId: z.string().uuid(),
    propertyId: z.string().uuid().nullable().optional(),
    serviceCaseId: z.string().uuid().nullable().optional(),
    title: z.string().trim().max(200).nullable().optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    lines: z.array(quoteLineSchema).max(200).default([]),
    expectedUpdatedAt: z.string().datetime().optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  });

  async function validateQuoteRelations(tx: any, body: any) {
    const customer = await tx.customer.findUnique({ where: { id: body.customerId } });
    if (!customer) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Kunde nicht gefunden.' });
    if (body.propertyId) {
      const prop = await tx.property.findUnique({ where: { id: body.propertyId } });
      if (!prop || prop.customerId !== body.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Objekt gehört nicht zum Kunden.' });
    }
    if (body.serviceCaseId) {
      const sc = await tx.serviceCase.findUnique({ where: { id: body.serviceCaseId } });
      if (!sc || sc.customerId !== body.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Servicefall gehört nicht zum Kunden.' });
      if (body.propertyId && sc.propertyId && sc.propertyId !== body.propertyId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Servicefall passt nicht zum Objekt.' });
    }
    for (const line of body.lines || []) {
      if (line.materialId) {
        const mat = await tx.material.findUnique({ where: { id: line.materialId } });
        if (!mat) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Artikel/Material nicht gefunden.' });
      }
    }
  }

  function quoteInclude() {
    return {
      customer: true,
      property: true,
      serviceCase: true,
      createdBy: { select: { id: true, displayName: true } },
      lines: { orderBy: { sortOrder: 'asc' as const } },
    };
  }

  app.get('/quotes', { preHandler: [requirePerm('quotes:read' as Permission)] }, async (req) => {
    const q = z.object({ q: z.string().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).parse((req as any).query || {});
    const where: any = {};
    if (q.q?.trim()) {
      const term = q.q.trim();
      where.OR = [{ title: { contains: term, mode: 'insensitive' } }, { notes: { contains: term, mode: 'insensitive' } }];
    }
    const [total, items] = await Promise.all([
      prisma.quote.count({ where }),
      prisma.quote.findMany({ where, include: quoteInclude(), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (q.page-1)*q.pageSize, take: q.pageSize }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
  });

  app.get('/quotes/:id', { preHandler: [requirePerm('quotes:read' as Permission)] }, async (req, reply) => {
    const quote = await prisma.quote.findUnique({ where: { id: (req.params as any).id }, include: quoteInclude() });
    if (!quote) return reply.code(404).send({ error: 'NOT_FOUND' });
    return quote;
  });

  app.post('/quotes', { preHandler: [requirePerm('quotes:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = quoteWriteSchema.parse(req.body);
    if (body.idempotencyKey) {
      const existing = await prisma.quote.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: quoteInclude() });
      if (existing) return existing; // idempotent retry
    }
    const calc = calcQuoteLines(body.lines || []);
    try {
      const created = await prisma.$transaction(async (tx) => {
        if (body.idempotencyKey) {
          const existing = await tx.quote.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
          if (existing) return existing;
        }
        await validateQuoteRelations(tx, body);
        const quote = await tx.quote.create({
          data: {
            customerId: body.customerId,
            propertyId: body.propertyId || null,
            serviceCaseId: body.serviceCaseId || null,
            status: 'DRAFT',
            currency: 'EUR',
            title: body.title || null,
            notes: body.notes || null,
            netTotalCents: calc.netTotalCents,
            taxTotalCents: calc.taxTotalCents,
            grossTotalCents: calc.grossTotalCents,
            taxBreakdown: calc.taxBreakdown as any,
            createdById: req.user?.sub,
            idempotencyKey: body.idempotencyKey || null,
            lines: { create: calc.normalized.map(l => ({ ...l, materialId: l.materialId || null, quantity: l.quantity as any, taxRatePercent: l.taxRatePercent as any })) },
          },
          include: quoteInclude(),
        });
        await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'quote.created', entity: 'quote', entityId: quote.id, meta: { lineCount: calc.normalized.length, currency: 'EUR' } as any } });
        return quote;
      });
      return created;
    } catch (e: any) {
      if (body.idempotencyKey && e?.code === 'P2002') {
        const existing = await prisma.quote.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: quoteInclude() });
        if (existing) return existing;
      }
      throw e;
    }
  });

  app.put('/quotes/:id', { preHandler: [requirePerm('quotes:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const id = (req.params as any).id;
    const body = quoteWriteSchema.parse(req.body);
    if (!body.expectedUpdatedAt) return reply.code(400).send({ error: 'EXPECTED_UPDATED_AT_REQUIRED' });
    const calc = calcQuoteLines(body.lines || []);
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.quote.findUnique({ where: { id }, include: { lines: true } });
      if (!existing) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      if (existing.status !== 'DRAFT') throw Object.assign(new Error('QUOTE_NOT_EDITABLE'), { statusCode: 409, code: 'QUOTE_NOT_EDITABLE', message: 'Nur Entwürfe können bearbeitet werden.' });
      if (existing.updatedAt.toISOString() !== body.expectedUpdatedAt) {
        throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT', message: 'Angebot wurde inzwischen geändert. Bitte neu laden.' });
      }
      await validateQuoteRelations(tx, body);
      // atomic version guard
      const claimed = await tx.quote.updateMany({
        where: { id, status: 'DRAFT', updatedAt: existing.updatedAt },
        data: {
          customerId: body.customerId,
          propertyId: body.propertyId || null,
          serviceCaseId: body.serviceCaseId || null,
          title: body.title || null,
          notes: body.notes || null,
          netTotalCents: calc.netTotalCents,
          taxTotalCents: calc.taxTotalCents,
          grossTotalCents: calc.grossTotalCents,
          taxBreakdown: calc.taxBreakdown as any,
        },
      });
      if (claimed.count !== 1) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT', message: 'Angebot wurde inzwischen geändert. Bitte neu laden.' });
      // replace lines atomically
      await tx.quoteLine.deleteMany({ where: { quoteId: id } });
      for (const l of calc.normalized) {
        await tx.quoteLine.create({ data: { quoteId: id, ...l, materialId: l.materialId || null, quantity: l.quantity as any, taxRatePercent: l.taxRatePercent as any } });
      }
      const saved = await tx.quote.findUniqueOrThrow({ where: { id }, include: quoteInclude() });
      await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'quote.updated', entity: 'quote', entityId: id, meta: { lineCount: calc.normalized.length } as any } });
      return saved;
    });
    return updated;
  });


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
    if (await getKillSwitch()) return reply.code(409).send({ error: 'KILL_SWITCH_ACTIVE', action: 'workflow.start' });
    const body = z.object({ idempotencyKey: z.string().min(1).max(200).optional() }).optional().parse(req.body);
    await ensureServiceCaseWorkflow();
    try {
      return await runServiceCaseWorkflow((req.params as any).serviceCaseId, req.user?.sub, { idempotencyKey: body?.idempotencyKey });
    } catch (e: any) {
      if (e instanceof WorkflowStartConflictError || e?.code === 'WORKFLOW_START_CONFLICT') {
        return reply.code(409).send({ error: 'WORKFLOW_START_CONFLICT' });
      }
      throw e;
    }
  });

  app.post('/approvals/:id/decide', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = z.object({ decision: z.enum(['APPROVED','REJECTED']), reason: z.string().optional() }).parse(req.body);
    // Kill-switch contract: APPROVE triggers operational follow-up (finalization) => blocked when STOP active.
    // REJECT is a safe-stop decision (no new operational follow-up) => allowed.
    if (body.decision === 'APPROVED' && await getKillSwitch()) {
      return reply.code(409).send({ error: 'KILL_SWITCH_ACTIVE', action: 'approval.approve' });
    }
    const approval = await decideApproval((req.params as any).id, body.decision, req.user!.sub, body.reason);
    if (body.decision === 'APPROVED') {
      if (await getKillSwitch()) {
        // STOP became active after decision but before finalization: do not create operational follow-ups.
        return reply.code(409).send({ error: 'KILL_SWITCH_ACTIVE', action: 'workflow.finalize', approvalId: approval.id });
      }
      const full = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } });
      if (full.instanceId) {
        try {
          await finalizeApprovedServiceCaseWorkflow(full.instanceId, req.user!.sub);
        } catch (e: any) {
          if (e instanceof WorkflowRecoveryError) return reply.code(e.statusCode).send({ error: e.code, instanceId: full.instanceId });
          if (e?.code === 'P2034') return reply.code(409).send({ error: 'FINALIZATION_CONFLICT', instanceId: full.instanceId });
          throw e;
        }
      }
    }
    return { approval };
  });

  // Authorized recovery for already-approved but not-yet-finalized workflows (e.g. STOP window / crash after approval).
  // Idempotent: completed executions return existing result without new side effects.
  app.post('/workflows/instances/:id/finalize', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const id = (req.params as any).id;
    try {
      const instance = await recoverApprovedServiceCaseWorkflow(id, req.user!.sub);
      return { instance, recovered: true };
    } catch (e: any) {
      if (e instanceof WorkflowRecoveryError) return reply.code(e.statusCode).send({ error: e.code, instanceId: id });
      // Serializable conflict / concurrent finalization: no mutation guaranteed by tx rollback.
      if (e?.code === 'P2034') {
        const current = await getWorkflowInstance(id);
        if (current && (current as any).status === 'COMPLETED') return { instance: current, recovered: true, idempotent: true };
        return reply.code(409).send({ error: 'FINALIZATION_CONFLICT', instanceId: id });
      }
      throw e;
    }
  });


  // Quote versioning / internal approval / documented external decision / controlled transfer (Etappe 1)
  function hashQuoteSnapshot(q: any, lines: any[]) {
    const payload = JSON.stringify({
      quoteId: q.id, versionNo: q.versionNo, currency: q.currency, title: q.title ?? null, notes: q.notes ?? null,
      customerId: q.customerId, propertyId: q.propertyId ?? null, serviceCaseId: q.serviceCaseId ?? null,
      netTotalCents: q.netTotalCents, taxTotalCents: q.taxTotalCents, grossTotalCents: q.grossTotalCents,
      lines: lines.map((l:any)=>({sortOrder:l.sortOrder,type:l.type,description:l.description,quantity:String(l.quantity),unit:l.unit,unitPriceCents:l.unitPriceCents,taxRatePercent:String(l.taxRatePercent),materialId:l.materialId??null,lineNetCents:l.lineNetCents,lineTaxCents:l.lineTaxCents,lineGrossCents:l.lineGrossCents}))
    });
    return createHash('sha256').update(payload).digest('hex');
  }

  app.get('/quotes/:id/versions', { preHandler: [requirePerm('quotes:read' as Permission)] }, async (req, reply) => {
    const quoteId = (req.params as any).id;
    const quote = await prisma.quote.findUnique({ where: { id: quoteId } });
    if (!quote) return reply.code(404).send({ error: 'NOT_FOUND' });
    const items = await prisma.quoteVersion.findMany({ where: { quoteId }, orderBy: [{ versionNo: 'desc' }], include: { lines: { orderBy: { sortOrder: 'asc' } }, approvedBy: {select:{id:true,displayName:true}}, decisionBy: {select:{id:true,displayName:true}}, transferredWorkOrder: {select:{id:true,status:true,serviceCaseId:true}} } });
    return { items };
  });

  app.post('/quotes/:id/approve', { preHandler: [requirePerm('quotes:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const quoteId = (req.params as any).id;
    const body = z.object({ expectedUpdatedAt: z.string().datetime() }).parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      const quote = await tx.quote.findUnique({ where: { id: quoteId }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
      if (!quote) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      if (quote.status !== 'DRAFT') throw Object.assign(new Error('QUOTE_NOT_EDITABLE'), { statusCode: 409, code: 'QUOTE_NOT_EDITABLE' });
      if (quote.updatedAt.toISOString() !== body.expectedUpdatedAt) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT', message: 'Angebot wurde inzwischen geändert. Bitte neu laden.' });
      if (quote.lines.length === 0) throw Object.assign(new Error('QUOTE_EMPTY'), { statusCode: 400, code: 'QUOTE_EMPTY', message: 'Angebot ohne Positionen kann nicht freigegeben werden.' });
      const versionNo = (quote.currentVersionNo || 0) + 1;
      const snapshotHash = hashQuoteSnapshot({ ...quote, versionNo }, quote.lines);
      const version = await tx.quoteVersion.create({
        data: {
          quoteId,
          versionNo,
          status: 'INTERNALLY_APPROVED',
          currency: quote.currency,
          title: quote.title,
          notes: quote.notes,
          customerId: quote.customerId,
          propertyId: quote.propertyId,
          serviceCaseId: quote.serviceCaseId,
          netTotalCents: quote.netTotalCents,
          taxTotalCents: quote.taxTotalCents,
          grossTotalCents: quote.grossTotalCents,
          taxBreakdown: quote.taxBreakdown as any,
          snapshotHash,
          createdById: req.user?.sub,
          approvedById: req.user?.sub,
          approvedAt: new Date(),
          lines: { create: quote.lines.map((l:any) => ({ sortOrder:l.sortOrder,type:l.type,description:l.description,quantity:l.quantity as any,unit:l.unit,unitPriceCents:l.unitPriceCents,taxRatePercent:l.taxRatePercent as any,materialId:l.materialId,lineNetCents:l.lineNetCents,lineTaxCents:l.lineTaxCents,lineGrossCents:l.lineGrossCents })) },
        },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await tx.quote.update({ where: { id: quoteId }, data: { currentVersionNo: versionNo } });
      await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'quote.version_approved_internal', entity: 'quote_version', entityId: version.id, meta: { quoteId, versionNo } as any } });
      return version;
    });
    return result;
  });

  app.post('/quotes/:id/versions/:versionId/decision', { preHandler: [requirePerm('quotes:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const { id: quoteId, versionId } = req.params as any;
    const body = z.object({ decision: z.enum(['ACCEPTED_DOCUMENTED','REJECTED_DOCUMENTED']), decisionDate: z.string().datetime(), decisionReference: z.string().trim().min(1).max(200), decisionNote: z.string().trim().max(2000).optional(), expectedVersionStatus: z.enum(['INTERNALLY_APPROVED']) }).parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      const version = await tx.quoteVersion.findUnique({ where: { id: versionId } });
      if (!version || version.quoteId !== quoteId) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      if (version.status !== body.expectedVersionStatus) throw Object.assign(new Error('INVALID_VERSION_STATE'), { statusCode: 409, code: 'INVALID_VERSION_STATE', message: `Version ist nicht im erwarteten Zustand (${version.status}).` });
      const claimed = await tx.quoteVersion.updateMany({
        where: { id: versionId, quoteId, status: body.expectedVersionStatus },
        data: { status: body.decision, decisionById: req.user?.sub, decisionAt: new Date(), decisionDate: new Date(body.decisionDate), decisionReference: body.decisionReference, decisionNote: body.decisionNote || null },
      });
      if (claimed.count !== 1) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT' });
      await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'quote.decision_documented', entity: 'quote_version', entityId: versionId, meta: { quoteId, versionNo: version.versionNo, decision: body.decision, decisionReference: body.decisionReference } as any } });
      return tx.quoteVersion.findUniqueOrThrow({ where: { id: versionId }, include: { lines: { orderBy: { sortOrder: 'asc' } }, approvedBy:{select:{id:true,displayName:true}}, decisionBy:{select:{id:true,displayName:true}}, transferredWorkOrder:{select:{id:true,status:true,serviceCaseId:true}} } });
    });
    return result;
  });

  app.post('/quotes/:id/versions/:versionId/transfer', { preHandler: [requirePerm('workorders:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const { id: quoteId, versionId } = req.params as any;
    const body = z.object({ idempotencyKey: z.string().trim().min(8).max(120), expectedVersionStatus: z.enum(['ACCEPTED_DOCUMENTED']) }).parse(req.body);
    // idempotent pre-check
    const existingVersion = await prisma.quoteVersion.findUnique({ where: { id: versionId }, include: { transferredWorkOrder: true } });
    if (!existingVersion || existingVersion.quoteId !== quoteId) return reply.code(404).send({ error: 'NOT_FOUND' });
    if (existingVersion.transferredWorkOrderId) return { version: existingVersion, workOrder: existingVersion.transferredWorkOrder, idempotent: true };

    const result = await prisma.$transaction(async (tx) => {
      const version = await tx.quoteVersion.findUnique({ where: { id: versionId } });
      if (!version || version.quoteId !== quoteId) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      if (version.status !== body.expectedVersionStatus) throw Object.assign(new Error('INVALID_VERSION_STATE'), { statusCode: 409, code: 'INVALID_VERSION_STATE', message: 'Nur eine dokumentiert angenommene Fassung kann übernommen werden.' });
      if (version.transferredWorkOrderId) {
        const wo = await tx.workOrder.findUnique({ where: { id: version.transferredWorkOrderId } });
        return { version, workOrder: wo, idempotent: true };
      }
      if (!version.serviceCaseId) throw Object.assign(new Error('SERVICE_CASE_REQUIRED'), { statusCode: 400, code: 'SERVICE_CASE_REQUIRED', message: 'Übernahme erfordert einen zugeordneten Servicefall.' });
      const sc = await tx.serviceCase.findUnique({ where: { id: version.serviceCaseId } });
      if (!sc || sc.customerId !== version.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH' });

      const wo = await tx.workOrder.create({ data: { serviceCaseId: version.serviceCaseId, status: 'PLANNED', summary: `Aus Angebot ${quoteId.slice(0,8)} V${version.versionNo}${version.title ? ': '+version.title : ''}` } });
      const claimed = await tx.quoteVersion.updateMany({ where: { id: versionId, quoteId, status: 'ACCEPTED_DOCUMENTED', transferredWorkOrderId: null }, data: { transferredWorkOrderId: wo.id, transferredAt: new Date(), transferredById: req.user?.sub } });
      if (claimed.count !== 1) {
        const fresh = await tx.quoteVersion.findUnique({ where: { id: versionId } });
        if (fresh?.transferredWorkOrderId) {
          const existingWo = await tx.workOrder.findUnique({ where: { id: fresh.transferredWorkOrderId } });
          return { version: fresh, workOrder: existingWo, idempotent: true };
        }
        throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT' });
      }
      await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'quote.transferred_to_work_order', entity: 'quote_version', entityId: versionId, meta: { quoteId, versionNo: version.versionNo, workOrderId: wo.id, idempotencyKey: body.idempotencyKey } as any } });
      return { version: await tx.quoteVersion.findUniqueOrThrow({ where: { id: versionId } }), workOrder: wo, idempotent: false };
    });
    return result;
  });

  // --- Invoice Drafts (Etappe 2): internal draft only, NO issuance, NO open receivable ---
  const invoiceLineSourceSchema = z.enum(['MANUAL','WORK_ORDER','REPORT_REVISION','QUOTE_VERSION']);
  const invoiceDraftLineSchema = z.object({
    sourceType: invoiceLineSourceSchema.default('MANUAL'),
    sourceId: z.string().uuid().nullable().optional(),
    sourceReference: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().min(1).max(500),
    quantity: z.union([z.string(), z.number()]).transform(v=>String(v)),
    unit: z.string().trim().min(1).max(30).default('Stk'),
    unitPriceCents: z.number().int().min(0).max(100000000),
    taxRatePercent: z.union([z.string(), z.number()]).transform(v=>String(v)),
  });
  const invoiceDraftWriteSchema = z.object({
    customerId: z.string().uuid(),
    propertyId: z.string().uuid().nullable().optional(),
    serviceCaseId: z.string().uuid().nullable().optional(),
    workOrderId: z.string().uuid().nullable().optional(),
    quoteVersionId: z.string().uuid().nullable().optional(),
    sourceReportRevisionId: z.string().uuid().nullable().optional(),
    title: z.string().trim().max(200).nullable().optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    lines: z.array(invoiceDraftLineSchema).max(200).default([]),
    expectedUpdatedAt: z.string().datetime().optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  });

  function calcInvoiceLines(lines: Array<z.infer<typeof invoiceDraftLineSchema>>) {
    const normalized = lines.map((l, idx) => {
      const qtyMilli = parseDecimalToScaled(l.quantity, 3, 'Menge');
      const taxMilli = parseDecimalToScaled(String(l.taxRatePercent), 2, 'Steuersatz');
      const description = l.description.trim();
      const unit = l.unit.trim() || 'Stk';
      if (qtyMilli <= 0n || qtyMilli > 1000000000n) throw Object.assign(new Error('INVALID_QUANTITY'), { statusCode: 400, code: 'INVALID_QUANTITY', message: 'Menge muss > 0 sein.' });
      const unitPriceCents = Number(l.unitPriceCents);
      if (!Number.isInteger(unitPriceCents) || unitPriceCents < 0 || unitPriceCents > 100000000) {
        throw Object.assign(new Error('INVALID_PRICE'), { statusCode: 400, code: 'INVALID_PRICE', message: 'Einzelpreis ungültig.' });
      }
      if (taxMilli < 0n || taxMilli > 10000n) throw Object.assign(new Error('INVALID_TAX_RATE'), { statusCode: 400, code: 'INVALID_TAX_RATE' });
      const net = roundHalfUpDiv(BigInt(unitPriceCents) * qtyMilli, 1000n);
      const tax = roundHalfUpDiv(net * taxMilli, 10000n);
      const gross = net + tax;
      if (net > 2147483647n || tax > 2147483647n || gross > 2147483647n) throw Object.assign(new Error('AMOUNT_TOO_LARGE'), { statusCode: 400, code: 'AMOUNT_TOO_LARGE' });
      return {
        sortOrder: idx,
        sourceType: l.sourceType || 'MANUAL',
        sourceId: l.sourceId || null,
        sourceReference: l.sourceReference?.trim() || null,
        description,
        quantity: (Number(qtyMilli) / 1000).toFixed(3),
        unit,
        unitPriceCents,
        taxRatePercent: (Number(taxMilli) / 100).toFixed(2),
        lineNetCents: Number(net),
        lineTaxCents: Number(tax),
        lineGrossCents: Number(gross),
      };
    });
    const byRate = new Map<string, { taxRatePercent: string; netCents: number; taxCents: number; grossCents: number }>();
    let netTotalCents = 0, taxTotalCents = 0, grossTotalCents = 0;
    for (const l of normalized) {
      netTotalCents += l.lineNetCents; taxTotalCents += l.lineTaxCents; grossTotalCents += l.lineGrossCents;
      const k = l.taxRatePercent;
      const cur = byRate.get(k) || { taxRatePercent: k, netCents: 0, taxCents: 0, grossCents: 0 };
      cur.netCents += l.lineNetCents; cur.taxCents += l.lineTaxCents; cur.grossCents += l.lineGrossCents;
      byRate.set(k, cur);
    }
    const taxBreakdown = Array.from(byRate.values()).sort((a,b)=>a.taxRatePercent.localeCompare(b.taxRatePercent));
    for (const t of [netTotalCents, taxTotalCents, grossTotalCents]) {
      if (!Number.isSafeInteger(t) || t < 0 || t > 2147483647) throw Object.assign(new Error('AMOUNT_TOO_LARGE'), { statusCode: 400, code: 'AMOUNT_TOO_LARGE' });
    }
    return { normalized, netTotalCents, taxTotalCents, grossTotalCents, taxBreakdown };
  }

  async function validateInvoiceDraftRelations(tx: any, body: any) {
    const customer = await tx.customer.findUnique({ where: { id: body.customerId } });
    if (!customer) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Kunde nicht gefunden.' });
    if (body.propertyId) {
      const property = await tx.property.findUnique({ where: { id: body.propertyId } });
      if (!property || property.customerId !== body.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Objekt gehört nicht zum Kunden.' });
    }
    let serviceCase: any = null;
    if (body.serviceCaseId) {
      serviceCase = await tx.serviceCase.findUnique({ where: { id: body.serviceCaseId } });
      if (!serviceCase || serviceCase.customerId !== body.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Servicefall gehört nicht zum Kunden.' });
      if (body.propertyId && serviceCase.propertyId && serviceCase.propertyId !== body.propertyId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Servicefall passt nicht zum Objekt.' });
    }
    if (body.workOrderId) {
      const wo = await tx.workOrder.findUnique({ where: { id: body.workOrderId } });
      if (!wo) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Arbeitsauftrag nicht gefunden.' });
      if (body.serviceCaseId && wo.serviceCaseId !== body.serviceCaseId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Arbeitsauftrag gehört nicht zum Servicefall.' });
      if (!body.serviceCaseId) {
        const woCase = await tx.serviceCase.findUnique({ where: { id: wo.serviceCaseId } });
        if (!woCase || woCase.customerId !== body.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Arbeitsauftrag gehört nicht zum Kunden.' });
      }
    }
    if (body.quoteVersionId) {
      const qv = await tx.quoteVersion.findUnique({ where: { id: body.quoteVersionId }, include: { quote: true } });
      if (!qv) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Angebotsversion nicht gefunden.' });
      if (qv.customerId !== body.customerId || qv.quote.customerId !== body.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Angebotsversion gehört nicht zum Kunden.' });
      if (body.serviceCaseId && qv.serviceCaseId && qv.serviceCaseId !== body.serviceCaseId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Angebotsversion passt nicht zum Servicefall.' });
    }
    if (body.sourceReportRevisionId) {
      const rev = await tx.workOrderReportRevision.findUnique({ where: { id: body.sourceReportRevisionId } });
      if (!rev) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Berichtsrevision nicht gefunden.' });
      if (body.workOrderId && rev.workOrderId !== body.workOrderId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Berichtsrevision gehört nicht zum Arbeitsauftrag.' });
    }
    for (const line of body.lines || []) {
      const st = line.sourceType || 'MANUAL';
      const sid = line.sourceId || null;
      if (st === 'MANUAL') continue;
      if (!sid) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Quellreferenz fehlt.' });
      if (st === 'WORK_ORDER') {
        const wo = await tx.workOrder.findUnique({ where: { id: sid }, include: { serviceCase: true } });
        if (!wo) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Arbeitsauftrag-Quelle nicht gefunden.' });
        if (wo.serviceCase.customerId !== body.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Quell-Arbeitsauftrag gehört nicht zum Kunden.' });
      } else if (st === 'REPORT_REVISION') {
        const rev = await tx.workOrderReportRevision.findUnique({ where: { id: sid }, include: { workOrder: { include: { serviceCase: true } } } });
        if (!rev) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Berichtsrevision-Quelle nicht gefunden.' });
        if (rev.workOrder.serviceCase.customerId !== body.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Quell-Berichtsrevision gehört nicht zum Kunden.' });
      } else if (st === 'QUOTE_VERSION') {
        const qv = await tx.quoteVersion.findUnique({ where: { id: sid }, include: { quote: true } });
        if (!qv) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Angebotsversion-Quelle nicht gefunden.' });
        if (qv.customerId !== body.customerId) throw Object.assign(new Error('RELATIONSHIP_MISMATCH'), { statusCode: 400, code: 'RELATIONSHIP_MISMATCH', message: 'Quell-Angebotsversion gehört nicht zum Kunden.' });
      }
    }
  }

  function invoiceDraftInclude() {
    return {
      customer: true, property: true, serviceCase: true, workOrder: true, quoteVersion: true,
      createdBy: { select: { id: true, displayName: true } },
      lines: { orderBy: { sortOrder: 'asc' as const } },
      allocations: { orderBy: { createdAt: 'asc' as const }, include: { paymentRecord: true, createdBy: { select: { id: true, displayName: true } } } },
    };
  }

  app.get('/invoice-drafts', { preHandler: [requirePerm('invoices:read' as Permission)] }, async (req) => {
    const q = z.object({ customerId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).parse((req as any).query || {});
    const where: any = {}; if (q.customerId) where.customerId = q.customerId;
    const [total, items] = await Promise.all([
      prisma.invoiceDraft.count({ where }),
      prisma.invoiceDraft.findMany({ where, include: invoiceDraftInclude(), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (q.page-1)*q.pageSize, take: q.pageSize }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
  });

  app.get('/invoice-drafts/:id', { preHandler: [requirePerm('invoices:read' as Permission)] }, async (req, reply) => {
    const item = await prisma.invoiceDraft.findUnique({ where: { id: (req.params as any).id }, include: invoiceDraftInclude() });
    if (!item) return reply.code(404).send({ error: 'NOT_FOUND' });
    return item;
  });

  app.post('/invoice-drafts', { preHandler: [requirePerm('invoices:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = invoiceDraftWriteSchema.parse(req.body);
    if (body.idempotencyKey) {
      const existing = await prisma.invoiceDraft.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: invoiceDraftInclude() });
      if (existing) return existing;
    }
    const calc = calcInvoiceLines(body.lines || []);
    try {
      const created = await prisma.$transaction(async (tx) => {
        if (body.idempotencyKey) {
          const existing = await tx.invoiceDraft.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
          if (existing) return existing;
        }
        await validateInvoiceDraftRelations(tx, body);
        const draft = await tx.invoiceDraft.create({
          data: {
            customerId: body.customerId, propertyId: body.propertyId || null, serviceCaseId: body.serviceCaseId || null,
            workOrderId: body.workOrderId || null, quoteVersionId: body.quoteVersionId || null, sourceReportRevisionId: body.sourceReportRevisionId || null,
            status: 'DRAFT', currency: 'EUR', title: body.title || null, notes: body.notes || null,
            netTotalCents: calc.netTotalCents, taxTotalCents: calc.taxTotalCents, grossTotalCents: calc.grossTotalCents,
            taxBreakdown: calc.taxBreakdown as any, createdById: req.user?.sub, idempotencyKey: body.idempotencyKey || null,
            // issueBlockedReason stays DB default (never client-controlled)
            lines: { create: calc.normalized.map(l => ({ ...l, quantity: l.quantity as any, taxRatePercent: l.taxRatePercent as any })) },
          },
          include: invoiceDraftInclude(),
        });
        await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'invoice_draft.created', entity: 'invoice_draft', entityId: draft.id, meta: { lineCount: calc.normalized.length, grossTotalCents: calc.grossTotalCents, issueBlocked: true } as any } });
        return draft;
      });
      return created;
    } catch (e: any) {
      if (body.idempotencyKey && e?.code === 'P2002') {
        const existing = await prisma.invoiceDraft.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: invoiceDraftInclude() });
        if (existing) return existing;
      }
      throw e;
    }
  });

  app.put('/invoice-drafts/:id', { preHandler: [requirePerm('invoices:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const id = (req.params as any).id;
    const body = invoiceDraftWriteSchema.parse(req.body);
    if (!body.expectedUpdatedAt) return reply.code(400).send({ error: 'EXPECTED_UPDATED_AT_REQUIRED' });
    const calc = calcInvoiceLines(body.lines || []);
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.invoiceDraft.findUnique({ where: { id } });
      if (!existing) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      if (existing.status !== 'DRAFT') throw Object.assign(new Error('INVOICE_DRAFT_NOT_EDITABLE'), { statusCode: 409, code: 'INVOICE_DRAFT_NOT_EDITABLE', message: 'Nur Entwürfe können bearbeitet werden.' });
      if (existing.updatedAt.toISOString() !== body.expectedUpdatedAt) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT', message: 'Entwurf wurde inzwischen geändert. Bitte neu laden.' });
      await validateInvoiceDraftRelations(tx, body);
      const claimed = await tx.invoiceDraft.updateMany({
        where: { id, status: 'DRAFT', updatedAt: existing.updatedAt },
        data: {
          customerId: body.customerId, propertyId: body.propertyId || null, serviceCaseId: body.serviceCaseId || null,
          workOrderId: body.workOrderId || null, quoteVersionId: body.quoteVersionId || null, sourceReportRevisionId: body.sourceReportRevisionId || null,
          title: body.title || null, notes: body.notes || null,
          netTotalCents: calc.netTotalCents, taxTotalCents: calc.taxTotalCents, grossTotalCents: calc.grossTotalCents,
          taxBreakdown: calc.taxBreakdown as any,
        },
      });
      if (claimed.count !== 1) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT', message: 'Entwurf wurde inzwischen geändert. Bitte neu laden.' });
      await tx.invoiceDraftLine.deleteMany({ where: { invoiceDraftId: id } });
      if (calc.normalized.length > 0) await tx.invoiceDraftLine.createMany({ data: calc.normalized.map(l => ({ ...l, invoiceDraftId: id, quantity: l.quantity as any, taxRatePercent: l.taxRatePercent as any })) });
      await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'invoice_draft.updated', entity: 'invoice_draft', entityId: id, meta: { lineCount: calc.normalized.length, grossTotalCents: calc.grossTotalCents } as any } });
      return tx.invoiceDraft.findUniqueOrThrow({ where: { id }, include: invoiceDraftInclude() });
    });
    return updated;
  });

  app.post('/invoice-drafts/:id/approve-internal', { preHandler: [requirePerm('invoices:approve' as Permission)] }, async (req: AuthedRequest) => {
    const id = (req.params as any).id;
    const body = z.object({ expectedUpdatedAt: z.string().datetime() }).parse(req.body);
    return prisma.$transaction(async (tx) => {
      const existing = await tx.invoiceDraft.findUnique({ where: { id } });
      if (!existing) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
      if (existing.status !== 'DRAFT') throw Object.assign(new Error('INVALID_STATE'), { statusCode: 409, code: 'INVALID_STATE', message: 'Nur DRAFT kann intern freigegeben werden.' });
      if (existing.updatedAt.toISOString() !== body.expectedUpdatedAt) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT' });
      const claimed = await tx.invoiceDraft.updateMany({ where: { id, status: 'DRAFT', updatedAt: existing.updatedAt }, data: { status: 'INTERNALLY_APPROVED' } });
      if (claimed.count !== 1) throw Object.assign(new Error('VERSION_CONFLICT'), { statusCode: 409, code: 'VERSION_CONFLICT' });
      await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'invoice_draft.approved_internal', entity: 'invoice_draft', entityId: id, meta: { issueBlocked: true } as any } });
      return tx.invoiceDraft.findUniqueOrThrow({ where: { id }, include: invoiceDraftInclude() });
    });
  });

  // --- Payment records (Etappe 2): manual receipt != allocation; no receivable auto-created ---
  const paymentRecordSchema = z.object({
    customerId: z.string().uuid(),
    amountCents: z.number().int().min(1).max(2147483647),
    currency: z.string().trim().default('EUR'),
    receivedAt: z.string().datetime(),
    method: z.string().trim().max(60).nullable().optional(),
    reference: z.string().trim().max(200).nullable().optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  });

  function paymentInclude() {
    return {
      customer: true,
      createdBy: { select: { id: true, displayName: true } },
      allocations: { orderBy: { createdAt: 'asc' as const }, include: { createdBy: { select: { id: true, displayName: true } }, correctsAllocation: true } },
      reversalRecord: { include: { createdBy: { select: { id: true, displayName: true } } } },
      correctsPaymentRecord: { select: { id: true, amountCents: true, currency: true, receivedAt: true, reference: true } },
    };
  }

  app.get('/payment-records', { preHandler: [requirePerm('invoices:read' as Permission)] }, async (req) => {
    const q = z.object({ customerId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).parse((req as any).query || {});
    const where: any = {}; if (q.customerId) where.customerId = q.customerId;
    const [total, items] = await Promise.all([
      prisma.paymentRecord.count({ where }),
      prisma.paymentRecord.findMany({ where, include: paymentInclude(), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (q.page-1)*q.pageSize, take: q.pageSize }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
  });

  app.get('/payment-records/:id', { preHandler: [requirePerm('invoices:read' as Permission)] }, async (req, reply) => {
    const item = await prisma.paymentRecord.findUnique({ where: { id: (req.params as any).id }, include: paymentInclude() });
    if (!item) return reply.code(404).send({ error: 'NOT_FOUND' });
    return item;
  });

  app.post('/payment-records', { preHandler: [requirePerm('invoices:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = paymentRecordSchema.parse(req.body);
    if (body.currency !== 'EUR') return reply.code(400).send({ error: 'UNSUPPORTED_CURRENCY', message: 'Nur EUR wird unterstützt.' });
    if (body.idempotencyKey) {
      const existing = await prisma.paymentRecord.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: paymentInclude() });
      if (existing) {
        const same = existing.customerId === body.customerId && existing.amountCents === body.amountCents && existing.currency === body.currency && existing.receivedAt.toISOString() === new Date(body.receivedAt).toISOString() && (existing.reference || null) === (body.reference || null);
        if (!same) return reply.code(409).send({ error: 'IDEMPOTENCY_CONFLICT', message: 'Gleicher Idempotenzschlüssel mit abweichender Eingabe.' });
        return existing;
      }
    }
    try {
      const created = await prisma.$transaction(async (tx) => {
        if (body.idempotencyKey) {
          const existing = await tx.paymentRecord.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: paymentInclude() });
          if (existing) {
            const same = existing.customerId === body.customerId && existing.amountCents === body.amountCents && existing.currency === body.currency && existing.receivedAt.toISOString() === new Date(body.receivedAt).toISOString() && (existing.reference || null) === (body.reference || null);
            if (!same) throw Object.assign(new Error('IDEMPOTENCY_CONFLICT'), { statusCode: 409, code: 'IDEMPOTENCY_CONFLICT', message: 'Gleicher Idempotenzschlüssel mit abweichender Eingabe.' });
            return existing;
          }
        }
        const customer = await tx.customer.findUnique({ where: { id: body.customerId } });
        if (!customer) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Kunde nicht gefunden.' });
        const rec = await tx.paymentRecord.create({
          data: {
            customerId: body.customerId,
            amountCents: body.amountCents,
            currency: body.currency,
            receivedAt: new Date(body.receivedAt),
            method: body.method || null,
            reference: body.reference || null,
            note: body.note || null,
            createdById: req.user?.sub,
            idempotencyKey: body.idempotencyKey || null,
          },
          include: paymentInclude(),
        });
        await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'payment_record.created', entity: 'payment_record', entityId: rec.id, meta: { amountCents: rec.amountCents, currency: rec.currency, customerId: rec.customerId, unallocated: true } as any } });
        return rec;
      });
      return created;
    } catch (e: any) {
      if (body.idempotencyKey && e?.code === 'P2002') {
        const existing = await prisma.paymentRecord.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: paymentInclude() });
        if (existing) {
          const same = existing.customerId === body.customerId && existing.amountCents === body.amountCents && existing.currency === body.currency && existing.receivedAt.toISOString() === new Date(body.receivedAt).toISOString() && (existing.reference || null) === (body.reference || null);
          if (!same) return reply.code(409).send({ error: 'IDEMPOTENCY_CONFLICT', message: 'Gleicher Idempotenzschlüssel mit abweichender Eingabe.' });
          return existing;
        }
      }
      throw e;
    }
  });


  // Full reversal (Storno) of an UNALLOCATED recorded payment entry. No amount mutation on original.
  app.post('/payment-records/:id/reverse', { preHandler: [requirePerm('invoices:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const id = (req.params as any).id;
    const body = z.object({
      reason: z.string().trim().min(3).max(500),
      idempotencyKey: z.string().trim().min(8).max(120).optional(),
    }).parse(req.body);

    // idempotent pre-check (same key => same result; different key irrelevant)
    if (body.idempotencyKey) {
      const existing = await prisma.paymentRecord.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: paymentInclude() });
      if (existing) {
        if (existing.kind !== 'REVERSAL' || existing.correctsPaymentRecordId !== id || (existing.correctionReason || '') !== body.reason) {
          return reply.code(409).send({ error: 'IDEMPOTENCY_CONFLICT', message: 'Gleicher Idempotenzschlüssel mit abweichender Eingabe.' });
        }
        return existing;
      }
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        if (body.idempotencyKey) {
          const existing = await tx.paymentRecord.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: paymentInclude() });
          if (existing) {
            if (existing.kind !== 'REVERSAL' || existing.correctsPaymentRecordId !== id || (existing.correctionReason || '') !== body.reason) {
              throw Object.assign(new Error('IDEMPOTENCY_CONFLICT'), { statusCode: 409, code: 'IDEMPOTENCY_CONFLICT', message: 'Gleicher Idempotenzschlüssel mit abweichender Eingabe.' });
            }
            return existing;
          }
        }

        // Lock original row to prevent parallel double reversal.
        const rows = await tx.$queryRaw<any[]>`SELECT id, "customerId", "amountCents", currency, "receivedAt", reference, kind, "correctsPaymentRecordId" FROM "PaymentRecord" WHERE id = ${id} FOR UPDATE`;
        const original = rows[0];
        if (!original) throw Object.assign(new Error('NOT_FOUND'), { statusCode: 404, code: 'NOT_FOUND' });
        if (original.kind !== 'ORIGINAL') throw Object.assign(new Error('INVALID_REVERSAL_TARGET'), { statusCode: 409, code: 'INVALID_REVERSAL_TARGET', message: 'Nur Original-Zahlungseingänge können storniert werden.' });

        const existingRev = await tx.paymentRecord.findUnique({ where: { correctsPaymentRecordId: id } });
        if (existingRev) {
          // already reversed - idempotent only when same idempotency key matched above; otherwise conflict
          throw Object.assign(new Error('ALREADY_REVERSED'), { statusCode: 409, code: 'ALREADY_REVERSED', message: 'Zahlungseingang wurde bereits vollständig storniert.' });
        }

        const allocCount = await tx.paymentAllocation.count({ where: { paymentRecordId: id } });
        if (allocCount > 0) throw Object.assign(new Error('REVERSAL_NOT_ALLOWED_ALLOCATED'), { statusCode: 409, code: 'REVERSAL_NOT_ALLOWED_ALLOCATED', message: 'Zugeordnete Zahlungseingänge können hier nicht storniert werden (Zuordnungskorrektur erforderlich).' });

        const reversal = await tx.paymentRecord.create({
          data: {
            customerId: original.customerId,
            amountCents: -Math.abs(original.amountCents), // server-derived counter amount
            currency: original.currency, // server-derived
            receivedAt: original.receivedAt, // keep reference context; audit has createdAt
            method: null,
            reference: original.reference,
            note: `Storno von Zahlungseingang ${original.id}`,
            status: 'RECORDED',
            kind: 'REVERSAL',
            correctionReason: body.reason,
            correctsPaymentRecordId: id,
            createdById: req.user?.sub,
            idempotencyKey: body.idempotencyKey || null,
          },
          include: paymentInclude(),
        });

        await tx.auditLog.create({ data: { actorId: req.user?.sub, action: 'payment_record.reversed', entity: 'payment_record', entityId: id, meta: { reversalId: reversal.id, originalAmountCents: original.amountCents, currency: original.currency, reason: body.reason } as any } });
        return reversal;
      });
      return result;
    } catch (e: any) {
      if (body.idempotencyKey && e?.code === 'P2002') {
        const existing = await prisma.paymentRecord.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: paymentInclude() });
        if (existing && existing.kind === 'REVERSAL' && existing.correctsPaymentRecordId === id) return existing;
        const byOriginal = await prisma.paymentRecord.findUnique({ where: { correctsPaymentRecordId: id } as any, include: paymentInclude() }).catch(()=>null);
        if (byOriginal) return reply.code(409).send({ error: 'ALREADY_REVERSED', message: 'Zahlungseingang wurde bereits vollständig storniert.' });
        return reply.code(409).send({ error: 'IDEMPOTENCY_CONFLICT', message: 'Konflikt bei Idempotenz/Parallel-Storno.' });
      }
      throw e;
    }
  });
  // Allocation endpoint: enforces "no permissible target => stays unallocated". Invoice drafts are NOT receivables.
  app.post('/payment-records/:id/allocations', { preHandler: [requirePerm('invoices:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const id = (req.params as any).id;
    const body = z.object({
      type: z.enum(['ALLOCATION','CORRECTION']).default('ALLOCATION'),
      amountCents: z.number().int().min(1).max(2147483647),
      invoiceDraftId: z.string().uuid().nullable().optional(),
      correctsAllocationId: z.string().uuid().nullable().optional(),
      note: z.string().trim().max(2000).nullable().optional(),
      idempotencyKey: z.string().trim().min(8).max(120).optional(),
    }).parse(req.body);

    // No permissible receivable target exists in this system state: invoice drafts are internal drafts, not issued invoices / not receivables.
    if (body.invoiceDraftId) {
      return reply.code(409).send({ error: 'NO_PERMISSIBLE_ALLOCATION_TARGET', message: 'Rechnungsentwurf ist keine Forderung. Ohne zulässiges Forderungsziel bleibt die Zahlung unzugeordnet.' });
    }
    return reply.code(409).send({ error: 'NO_PERMISSIBLE_ALLOCATION_TARGET', message: 'Kein zulässiges Zuordnungsziel vorhanden. Zahlung bleibt unzugeordnet (keine Dummy-Forderung).' });
  });

  // --- Material ledger / reservations / purchase orders (Etappe 3) ---
  const qtyToMilli = (v: any) => {
    const n = parseDecimalToScaled(String(v ?? ''), 3, 'Menge');
    if (n <= 0n || n > 2147483647n) throw Object.assign(new Error('INVALID_QUANTITY'), { statusCode: 400, code: 'INVALID_QUANTITY', message: 'Menge muss > 0 sein.' });
    return Number(n);
  };
  const milliToQty = (m: number) => (m/1000).toFixed(3);

  async function getOrCreateStock(tx: any, materialId: string) {
    await tx.materialStock.upsert({ where: { materialId }, create: { materialId, physicalQtyMilli: 0, reservedQtyMilli: 0 }, update: {} });
    const rows = await tx.$queryRaw<any[]>`SELECT "materialId","physicalQtyMilli","reservedQtyMilli" FROM "MaterialStock" WHERE "materialId" = ${materialId} FOR UPDATE`;
    return rows[0];
  }
  function assertUnit(materialUnit: string, unit: string) {
    if (String(unit || '').trim() !== String(materialUnit || '').trim()) throw Object.assign(new Error('UNIT_MISMATCH'), { statusCode: 400, code: 'UNIT_MISMATCH', message: 'Einheit passt nicht zum Materialstamm.' });
  }
  async function ensureWorkOrderAccess(tx: any, req: AuthedRequest, workOrderId: string) {
    const wo = await tx.workOrder.findUnique({ where: { id: workOrderId }, include: { serviceCase: true } });
    if (!wo) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode: 400, code: 'INVALID_REFERENCE', message: 'Arbeitsauftrag nicht gefunden.' });
    const role = req.user?.role;
    if (role === 'MONTEUR') {
      if (!wo.assignedUserId || wo.assignedUserId !== req.user?.sub) throw Object.assign(new Error('FORBIDDEN'), { statusCode: 403, code: 'FORBIDDEN', message: 'Nur eigener zugewiesener Auftrag erlaubt.' });
    } else if (!hasPermission(role as any, 'materials:write' as Permission) && !hasPermission(role as any, 'workorders:write' as Permission) && role !== 'ADMIN' && role !== 'GESCHAEFTSFUEHRUNG') {
      throw Object.assign(new Error('FORBIDDEN'), { statusCode: 403, code: 'FORBIDDEN' });
    }
    return wo;
  }

  app.get('/materials/stock', { preHandler: [requirePerm('materials:read' as Permission)] }, async () => {
    const materials = await prisma.material.findMany({ include: { supplier: true, stock: true }, orderBy: { name: 'asc' } });
    return { items: materials.map((m:any)=>({ ...m, physicalQty: milliToQty(m.stock?.physicalQtyMilli ?? 0), reservedQty: milliToQty(m.stock?.reservedQtyMilli ?? 0), availableQty: milliToQty((m.stock?.physicalQtyMilli ?? 0) - (m.stock?.reservedQtyMilli ?? 0)) })) };
  });

  app.get('/materials/:id/movements', { preHandler: [requirePerm('materials:read' as Permission)] }, async (req) => {
    const materialId = (req.params as any).id;
    const items = await prisma.materialMovement.findMany({ where: { materialId }, orderBy: [{ createdAt:'desc' }, { id:'desc' }], take: 200, include: { createdBy: { select: { id:true, displayName:true } } } });
    return { items: items.map((m:any)=>({ ...m, quantity: milliToQty(m.quantityMilli) })) };
  });

  app.get('/material-reservations', { preHandler: [requirePerm('materials:read' as Permission)] }, async (req) => {
    const q = z.object({ workOrderId: z.string().uuid().optional(), materialId: z.string().uuid().optional() }).parse((req as any).query || {});
    const where:any = {}; if(q.workOrderId) where.workOrderId=q.workOrderId; if(q.materialId) where.materialId=q.materialId;
    const items = await prisma.materialReservation.findMany({ where, orderBy: [{ createdAt:'desc' }], take: 200, include: { material:true, workOrder:true } });
    return { items: items.map((r:any)=>({ ...r, quantity: milliToQty(r.quantityMilli), remainingQty: milliToQty(r.remainingMilli) })) };
  });

  app.post('/material-reservations', { preHandler: [requirePerm('materials:read' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = z.object({ materialId:z.string().uuid(), workOrderId:z.string().uuid(), quantity:z.union([z.string(),z.number()]).transform(String), note:z.string().trim().max(500).optional(), idempotencyKey:z.string().trim().min(8).max(120).optional() }).parse(req.body);
    const qtyMilli = qtyToMilli(body.quantity);
    if (body.idempotencyKey) {
      const existing = await prisma.materialReservation.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
      if (existing) {
        const same = existing.materialId===body.materialId && existing.workOrderId===body.workOrderId && existing.quantityMilli===qtyMilli;
        if(!same) return reply.code(409).send({ error:'IDEMPOTENCY_CONFLICT', message:'Gleicher Idempotenzschlüssel mit abweichender Eingabe.' });
        return { ...existing, quantity: milliToQty(existing.quantityMilli), remainingQty: milliToQty(existing.remainingMilli) };
      }
    }
    try {
      const result = await prisma.$transaction(async (tx) => {
        if (body.idempotencyKey) {
          const existing = await tx.materialReservation.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
          if (existing) {
            const same = existing.materialId===body.materialId && existing.workOrderId===body.workOrderId && existing.quantityMilli===qtyMilli;
            if(!same) throw Object.assign(new Error('IDEMPOTENCY_CONFLICT'), { statusCode:409, code:'IDEMPOTENCY_CONFLICT' });
            return existing;
          }
        }
        const material = await tx.material.findUnique({ where: { id: body.materialId } });
        if (!material) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE', message:'Material nicht gefunden.' });
        await ensureWorkOrderAccess(tx, req, body.workOrderId);
        const stock = await getOrCreateStock(tx, material.id);
        const available = stock.physicalQtyMilli - stock.reservedQtyMilli;
        if (available < qtyMilli) throw Object.assign(new Error('INSUFFICIENT_AVAILABLE_STOCK'), { statusCode:409, code:'INSUFFICIENT_AVAILABLE_STOCK', message:'Nicht genügend verfügbarer Bestand.' });
        const updated = await tx.materialStock.updateMany({ where: { materialId: material.id, reservedQtyMilli: stock.reservedQtyMilli, physicalQtyMilli: stock.physicalQtyMilli }, data: { reservedQtyMilli: { increment: qtyMilli } } });
        if (updated.count !== 1) throw Object.assign(new Error('CONCURRENCY_CONFLICT'), { statusCode:409, code:'CONCURRENCY_CONFLICT' });
        const reservation = await tx.materialReservation.create({ data: { materialId: material.id, workOrderId: body.workOrderId, quantityMilli: qtyMilli, remainingMilli: qtyMilli, unit: material.unit, status:'ACTIVE', createdById: req.user?.sub, idempotencyKey: body.idempotencyKey || null } });
        await tx.auditLog.create({ data: { actorId: req.user?.sub, action:'material.reserved', entity:'material_reservation', entityId: reservation.id, meta:{ materialId:material.id, workOrderId:body.workOrderId, quantityMilli:qtyMilli, unit:material.unit } as any } });
        return reservation;
      });
      return { ...result, quantity: milliToQty(result.quantityMilli), remainingQty: milliToQty(result.remainingMilli) };
    } catch(e:any){
      if (body.idempotencyKey && e?.code === 'P2002') {
        const existing = await prisma.materialReservation.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
        if (existing) return { ...existing, quantity: milliToQty(existing.quantityMilli), remainingQty: milliToQty(existing.remainingMilli) };
      }
      throw e;
    }
  });

  app.post('/material-reservations/:id/release', { preHandler: [requirePerm('materials:read' as Permission)] }, async (req: AuthedRequest, reply) => {
    const id = (req.params as any).id;
    const body = z.object({ idempotencyKey: z.string().trim().min(8).max(120).optional() }).parse(req.body || {});
    const result = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<any[]>`SELECT * FROM "MaterialReservation" WHERE id = ${id} FOR UPDATE`;
      const resv = rows[0];
      if (!resv) throw Object.assign(new Error('NOT_FOUND'), { statusCode:404, code:'NOT_FOUND' });
      await ensureWorkOrderAccess(tx, req, resv.workOrderId);
      if (resv.status !== 'ACTIVE') {
        if (resv.status === 'RELEASED') return resv;
        throw Object.assign(new Error('INVALID_STATE'), { statusCode:409, code:'INVALID_STATE' });
      }
      const stock = await getOrCreateStock(tx, resv.materialId);
      const releaseMilli = resv.remainingMilli;
      if (stock.reservedQtyMilli < releaseMilli) throw Object.assign(new Error('STOCK_INVARIANT'), { statusCode:409, code:'STOCK_INVARIANT' });
      await tx.materialStock.update({ where: { materialId: resv.materialId }, data: { reservedQtyMilli: { decrement: releaseMilli } } });
      const updated = await tx.materialReservation.update({ where: { id }, data: { status:'RELEASED', remainingMilli:0, releasedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId:req.user?.sub, action:'material.reservation_released', entity:'material_reservation', entityId:id, meta:{ releasedMilli: releaseMilli } as any } });
      return updated;
    });
    return { ...result, quantity: milliToQty(result.quantityMilli), remainingQty: milliToQty(result.remainingMilli) };
  });

  app.post('/material-movements', { preHandler: [requirePerm('materials:read' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = z.object({
      materialId: z.string().uuid(),
      type: z.enum(['ACCESS','CONSUMPTION','RETURN']),
      quantity: z.union([z.string(),z.number()]).transform(String),
      workOrderId: z.string().uuid().nullable().optional(),
      reservationId: z.string().uuid().nullable().optional(),
      sourceMovementId: z.string().uuid().nullable().optional(),
      note: z.string().trim().max(500).nullable().optional(),
      unitCostCents: z.number().int().min(0).max(2147483647).nullable().optional(),
      idempotencyKey: z.string().trim().min(8).max(120).optional(),
    }).parse(req.body);
    const qtyMilli = qtyToMilli(body.quantity);
    if (body.idempotencyKey) {
      const existing = await prisma.materialMovement.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
      if (existing) {
        const same = existing.materialId===body.materialId && existing.type===body.type && existing.quantityMilli===qtyMilli && (existing.workOrderId||null)===(body.workOrderId||null) && (existing.reservationId||null)===(body.reservationId||null) && (existing.sourceMovementId||null)===(body.sourceMovementId||null);
        if(!same) return reply.code(409).send({ error:'IDEMPOTENCY_CONFLICT' });
        return { ...existing, quantity: milliToQty(existing.quantityMilli) };
      }
    }
    try {
      const result = await prisma.$transaction(async (tx) => {
        if (body.idempotencyKey) {
          const existing = await tx.materialMovement.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
          if (existing) {
            const same = existing.materialId===body.materialId && existing.type===body.type && existing.quantityMilli===qtyMilli && (existing.workOrderId||null)===(body.workOrderId||null) && (existing.reservationId||null)===(body.reservationId||null) && (existing.sourceMovementId||null)===(body.sourceMovementId||null);
            if(!same) throw Object.assign(new Error('IDEMPOTENCY_CONFLICT'), { statusCode:409, code:'IDEMPOTENCY_CONFLICT' });
            return existing;
          }
        }
        const material = await tx.material.findUnique({ where: { id: body.materialId } });
        if (!material) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE', message:'Material nicht gefunden.' });
        const stock = await getOrCreateStock(tx, material.id);
        const role = req.user?.role;

        if (body.type === 'ACCESS') {
          if (!(role === 'ADMIN' || role === 'GESCHAEFTSFUEHRUNG' || hasPermission(role as any, 'materials:write' as Permission))) throw Object.assign(new Error('FORBIDDEN'), { statusCode:403, code:'FORBIDDEN' });
          if (body.workOrderId || body.reservationId || body.sourceMovementId) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE' });
          const unitCostCents = body.unitCostCents ?? material.purchasePriceCents ?? null;
          const totalCostCents = unitCostCents != null ? Math.round((unitCostCents * qtyMilli) / 1000) : null;
          await tx.materialStock.update({ where: { materialId: material.id }, data: { physicalQtyMilli: { increment: qtyMilli } } });
          const mv = await tx.materialMovement.create({ data: { materialId: material.id, type:'ACCESS', quantityMilli:qtyMilli, unit:material.unit, unitCostCents, totalCostCents, note: body.note || null, createdById: req.user?.sub, idempotencyKey: body.idempotencyKey || null } });
          await tx.auditLog.create({ data: { actorId:req.user?.sub, action:'material.access', entity:'material_movement', entityId: mv.id, meta:{ materialId:material.id, quantityMilli:qtyMilli, unitCostCents } as any } });
          return mv;
        }

        if (body.type === 'CONSUMPTION') {
          if (!body.workOrderId) throw Object.assign(new Error('WORK_ORDER_REQUIRED'), { statusCode:400, code:'WORK_ORDER_REQUIRED' });
          await ensureWorkOrderAccess(tx, req, body.workOrderId);
          let reservation:any = null;
          if (body.reservationId) {
            const rows = await tx.$queryRaw<any[]>`SELECT * FROM "MaterialReservation" WHERE id = ${body.reservationId} FOR UPDATE`;
            reservation = rows[0];
            if (!reservation || reservation.materialId !== material.id || reservation.workOrderId !== body.workOrderId) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE', message:'Reservierung passt nicht.' });
            if (reservation.status !== 'ACTIVE' || reservation.remainingMilli < qtyMilli) throw Object.assign(new Error('RESERVATION_INSUFFICIENT'), { statusCode:409, code:'RESERVATION_INSUFFICIENT' });
          }
          const availableUnreserved = stock.physicalQtyMilli - stock.reservedQtyMilli;
          if (!reservation && availableUnreserved < qtyMilli) throw Object.assign(new Error('INSUFFICIENT_AVAILABLE_STOCK'), { statusCode:409, code:'INSUFFICIENT_AVAILABLE_STOCK' });
          if (stock.physicalQtyMilli < qtyMilli) throw Object.assign(new Error('INSUFFICIENT_STOCK'), { statusCode:409, code:'INSUFFICIENT_STOCK' });
          // apply stock change
          if (reservation) {
            await tx.materialStock.update({ where: { materialId: material.id }, data: { physicalQtyMilli: { decrement: qtyMilli }, reservedQtyMilli: { decrement: qtyMilli } } });
            const newRemaining = reservation.remainingMilli - qtyMilli;
            await tx.materialReservation.update({ where: { id: reservation.id }, data: { remainingMilli: newRemaining, status: newRemaining === 0 ? 'FULFILLED' : 'ACTIVE', fulfilledAt: newRemaining === 0 ? new Date() : null } });
          } else {
            // unreserved consumption: only free stock, do not touch reservedQty
            const updated = await tx.materialStock.updateMany({ where: { materialId: material.id, physicalQtyMilli: stock.physicalQtyMilli, reservedQtyMilli: stock.reservedQtyMilli }, data: { physicalQtyMilli: { decrement: qtyMilli } } });
            if (updated.count !== 1) throw Object.assign(new Error('CONCURRENCY_CONFLICT'), { statusCode:409, code:'CONCURRENCY_CONFLICT' });
            // ensure invariant still holds
            const after = await tx.materialStock.findUnique({ where: { materialId: material.id } });
            if (!after || after.physicalQtyMilli < after.reservedQtyMilli || after.physicalQtyMilli < 0) throw Object.assign(new Error('INSUFFICIENT_AVAILABLE_STOCK'), { statusCode:409, code:'INSUFFICIENT_AVAILABLE_STOCK' });
          }
          const unitCostCents = material.purchasePriceCents ?? null; // snapshot from master; do not trust technician
          const totalCostCents = unitCostCents != null ? Math.round((unitCostCents * qtyMilli) / 1000) : null;
          const mv = await tx.materialMovement.create({ data: { materialId: material.id, type:'CONSUMPTION', quantityMilli:qtyMilli, unit:material.unit, unitCostCents, totalCostCents, workOrderId: body.workOrderId, reservationId: reservation?.id || null, note: body.note || null, createdById: req.user?.sub, idempotencyKey: body.idempotencyKey || null } });
          await tx.auditLog.create({ data: { actorId:req.user?.sub, action:'material.consumed', entity:'material_movement', entityId: mv.id, meta:{ materialId:material.id, workOrderId:body.workOrderId, quantityMilli:qtyMilli, reservationId: reservation?.id || null, unitCostCents } as any } });
          return mv;
        }

        // RETURN
        if (!body.workOrderId || !body.sourceMovementId) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE', message:'Rückgabe benötigt Arbeitsauftrag und Quell-Verbrauch.' });
        await ensureWorkOrderAccess(tx, req, body.workOrderId);
        const sourceRows = await tx.$queryRaw<any[]>`SELECT * FROM "MaterialMovement" WHERE id = ${body.sourceMovementId} FOR UPDATE`;
        const source = sourceRows[0];
        if (!source || source.type !== 'CONSUMPTION' || source.materialId !== material.id || source.workOrderId !== body.workOrderId) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE', message:'Quell-Verbrauch ungültig.' });
        const returnedAgg = await tx.materialMovement.aggregate({ where: { sourceMovementId: source.id, type:'RETURN' }, _sum: { quantityMilli: true } });
        const alreadyReturned = returnedAgg._sum.quantityMilli || 0;
        if (alreadyReturned + qtyMilli > source.quantityMilli) throw Object.assign(new Error('RETURN_EXCEEDS_CONSUMED'), { statusCode:409, code:'RETURN_EXCEEDS_CONSUMED', message:'Rückgabe überschreitet verbrauchte Menge.' });
        await tx.materialStock.update({ where: { materialId: material.id }, data: { physicalQtyMilli: { increment: qtyMilli } } });
        const unitCostCents = source.unitCostCents; // historical cost from original consumption
        const totalCostCents = unitCostCents != null ? Math.round((unitCostCents * qtyMilli) / 1000) : null;
        const mv = await tx.materialMovement.create({ data: { materialId: material.id, type:'RETURN', quantityMilli:qtyMilli, unit:material.unit, unitCostCents, totalCostCents, workOrderId: body.workOrderId, sourceMovementId: source.id, note: body.note || null, createdById: req.user?.sub, idempotencyKey: body.idempotencyKey || null } });
        await tx.auditLog.create({ data: { actorId:req.user?.sub, action:'material.returned', entity:'material_movement', entityId: mv.id, meta:{ materialId:material.id, workOrderId:body.workOrderId, sourceMovementId:source.id, quantityMilli:qtyMilli, unitCostCents } as any } });
        return mv;
      });
      return { ...result, quantity: milliToQty(result.quantityMilli) };
    } catch(e:any){
      if (body.idempotencyKey && e?.code === 'P2002') {
        const existing = await prisma.materialMovement.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
        if (existing) return { ...existing, quantity: milliToQty(existing.quantityMilli) };
      }
      throw e;
    }
  });

  app.get('/purchase-orders', { preHandler: [requirePerm('materials:read' as Permission)] }, async () => {
    const items = await prisma.purchaseOrder.findMany({ orderBy:[{createdAt:'desc'}], take:100, include:{ supplier:true, lines:{ include:{ material:true } }, receipts:{ include:{ lines:true } } } });
    return { items };
  });

  app.post('/purchase-orders', { preHandler: [requirePerm('materials:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const body = z.object({ supplierId:z.string().uuid(), notes:z.string().trim().max(1000).nullable().optional(), idempotencyKey:z.string().trim().min(8).max(120).optional(), lines:z.array(z.object({ materialId:z.string().uuid(), quantity:z.union([z.string(),z.number()]).transform(String), unitCostCents:z.number().int().min(0).max(2147483647) })).min(1).max(200) }).parse(req.body);
    if (body.idempotencyKey) {
      const ex = await prisma.purchaseOrder.findUnique({ where:{ idempotencyKey: body.idempotencyKey }, include:{ lines:true } });
      if (ex) return ex;
    }
    try {
      const created = await prisma.$transaction(async (tx) => {
        if (body.idempotencyKey) { const ex = await tx.purchaseOrder.findUnique({ where:{ idempotencyKey: body.idempotencyKey }, include:{ lines:true } }); if (ex) return ex; }
        const supplier = await tx.supplier.findUnique({ where:{ id: body.supplierId } });
        if (!supplier) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE' });
        const lines = [] as any[];
        for (const l of body.lines) {
          const mat = await tx.material.findUnique({ where:{ id:l.materialId } });
          if (!mat) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE' });
          const q = qtyToMilli(l.quantity);
          lines.push({ materialId: mat.id, quantityMilli:q, receivedQtyMilli:0, unit:mat.unit, unitCostCents:l.unitCostCents });
        }
        const po = await tx.purchaseOrder.create({ data:{ supplierId: body.supplierId, status:'DRAFT', notes: body.notes||null, createdById:req.user?.sub, idempotencyKey: body.idempotencyKey||null, lines:{ create: lines } }, include:{ lines:true, supplier:true } });
        await tx.auditLog.create({ data:{ actorId:req.user?.sub, action:'purchase_order.created', entity:'purchase_order', entityId:po.id, meta:{ lineCount: lines.length } as any } });
        return po;
      });
      return created;
    } catch(e:any){
      if (body.idempotencyKey && e?.code==='P2002') { const ex = await prisma.purchaseOrder.findUnique({ where:{ idempotencyKey: body.idempotencyKey }, include:{ lines:true } }); if (ex) return ex; }
      throw e;
    }
  });

  app.post('/purchase-orders/:id/receipts', { preHandler: [requirePerm('materials:write' as Permission)] }, async (req: AuthedRequest, reply) => {
    const poId = (req.params as any).id;
    const body = z.object({ idempotencyKey:z.string().trim().min(8).max(120).optional(), note:z.string().trim().max(1000).nullable().optional(), lines:z.array(z.object({ purchaseOrderLineId:z.string().uuid(), quantity:z.union([z.string(),z.number()]).transform(String) })).min(1).max(200) }).parse(req.body);
    const normalizedReceiptNote = body.note ?? null;
    const normalizedReceiptLines = body.lines.map((l:any)=>({ purchaseOrderLineId: l.purchaseOrderLineId, quantityMilli: qtyToMilli(l.quantity) })).sort((a:any,b:any)=>a.purchaseOrderLineId.localeCompare(b.purchaseOrderLineId) || a.quantityMilli-b.quantityMilli);
    const receiptInputMatches = (ex:any) => {
      if (!ex || ex.purchaseOrderId !== poId) return false;
      if ((ex.note ?? null) !== normalizedReceiptNote) return false;
      const exLines = (ex.lines||[]).map((l:any)=>({ purchaseOrderLineId: l.purchaseOrderLineId, quantityMilli: l.quantityMilli })).sort((a:any,b:any)=>a.purchaseOrderLineId.localeCompare(b.purchaseOrderLineId) || a.quantityMilli-b.quantityMilli);
      if (exLines.length !== normalizedReceiptLines.length) return false;
      return exLines.every((l:any,i:number)=>l.purchaseOrderLineId===normalizedReceiptLines[i].purchaseOrderLineId && l.quantityMilli===normalizedReceiptLines[i].quantityMilli);
    };
    if (body.idempotencyKey) {
      const ex = await prisma.goodsReceipt.findUnique({ where:{ idempotencyKey: body.idempotencyKey }, include:{ lines:true } });
      if (ex) {
        if (!receiptInputMatches(ex)) return reply.code(409).send({ error:'IDEMPOTENCY_CONFLICT', message:'Gleicher Idempotenzschlüssel mit abweichender Eingabe.' });
        return ex;
      }
    }
    try {
      const result = await prisma.$transaction(async (tx) => {
        if (body.idempotencyKey) {
          const ex = await tx.goodsReceipt.findUnique({ where:{ idempotencyKey: body.idempotencyKey }, include:{ lines:true } });
          if (ex) {
            if (!receiptInputMatches(ex)) throw Object.assign(new Error('IDEMPOTENCY_CONFLICT'), { statusCode:409, code:'IDEMPOTENCY_CONFLICT', message:'Gleicher Idempotenzschlüssel mit abweichender Eingabe.' });
            return ex;
          }
        }
        const po = await tx.purchaseOrder.findUnique({ where:{ id: poId }, include:{ lines:true } });
        if (!po) throw Object.assign(new Error('NOT_FOUND'), { statusCode:404, code:'NOT_FOUND' });
        if (po.status === 'RECEIVED' || po.status === 'CANCELLED') throw Object.assign(new Error('INVALID_STATE'), { statusCode:409, code:'INVALID_STATE' });
        const receipt = await tx.goodsReceipt.create({ data:{ purchaseOrderId: poId, note: normalizedReceiptNote, createdById:req.user?.sub, idempotencyKey: body.idempotencyKey||null } });
        for (const l of body.lines) {
          const qtyMilli = qtyToMilli(l.quantity);
          const rows = await tx.$queryRaw<any[]>`SELECT * FROM "PurchaseOrderLine" WHERE id = ${l.purchaseOrderLineId} FOR UPDATE`;
          const pol = rows[0];
          if (!pol || pol.purchaseOrderId !== poId) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE', message:'Bestellposition ungültig.' });
          if (pol.receivedQtyMilli + qtyMilli > pol.quantityMilli) throw Object.assign(new Error('OVER_RECEIPT'), { statusCode:409, code:'OVER_RECEIPT', message:'Überlieferung nicht zulässig.' });
          const mat = await tx.material.findUnique({ where:{ id: pol.materialId } });
          if (!mat) throw Object.assign(new Error('INVALID_REFERENCE'), { statusCode:400, code:'INVALID_REFERENCE' });
          const stock = await getOrCreateStock(tx, mat.id);
          await tx.materialStock.update({ where:{ materialId: mat.id }, data:{ physicalQtyMilli: { increment: qtyMilli } } });
          const grLine = await tx.goodsReceiptLine.create({ data:{ goodsReceiptId: receipt.id, purchaseOrderLineId: pol.id, quantityMilli: qtyMilli, unitCostCents: pol.unitCostCents } });
          await tx.materialMovement.create({ data:{ materialId: mat.id, type:'ACCESS', quantityMilli: qtyMilli, unit: mat.unit, unitCostCents: pol.unitCostCents, totalCostCents: Math.round((pol.unitCostCents * qtyMilli)/1000), goodsReceiptLineId: grLine.id, note: `Wareneingang PO ${poId}`, createdById: req.user?.sub } });
          const newReceived = pol.receivedQtyMilli + qtyMilli;
          await tx.purchaseOrderLine.update({ where:{ id: pol.id }, data:{ receivedQtyMilli: newReceived } });
        }
        const refreshed = await tx.purchaseOrderLine.findMany({ where:{ purchaseOrderId: poId } });
        const allReceived = refreshed.every((x:any)=>x.receivedQtyMilli >= x.quantityMilli);
        const someReceived = refreshed.some((x:any)=>x.receivedQtyMilli > 0);
        await tx.purchaseOrder.update({ where:{ id: poId }, data:{ status: allReceived ? 'RECEIVED' : (someReceived ? 'PARTIALLY_RECEIVED' : 'DRAFT') } });
        await tx.auditLog.create({ data:{ actorId:req.user?.sub, action:'goods_receipt.created', entity:'goods_receipt', entityId: receipt.id, meta:{ purchaseOrderId: poId } as any } });
        return tx.goodsReceipt.findUniqueOrThrow({ where:{ id: receipt.id }, include:{ lines:true } });
      });
      return result;
    } catch(e:any){
      if (body.idempotencyKey && e?.code==='P2002') {
        const ex = await prisma.goodsReceipt.findUnique({ where:{ idempotencyKey: body.idempotencyKey }, include:{ lines:true } });
        if (ex) {
          if (!receiptInputMatches(ex)) return reply.code(409).send({ error:'IDEMPOTENCY_CONFLICT', message:'Gleicher Idempotenzschlüssel mit abweichender Eingabe.' });
          return ex;
        }
      }
      throw e;
    }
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
    const code = (typeof anyErr.code === 'string' && anyErr.code) ? anyErr.code : (status === 500 ? 'INTERNAL_ERROR' : (anyErr.message || 'ERROR'));
    return reply.code(status).send({ error: code, message: anyErr.message });
  });

  return app;
}
