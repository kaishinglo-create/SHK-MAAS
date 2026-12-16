import { z } from 'zod';
import { ROLES } from './roles.js';

export const roleSchema = z.enum(ROLES);
export const uuidSchema = z.string().uuid();
export const emailSchema = z.string().email();
export const phoneSchema = z.string().min(3).max(40).optional();
export const addressSchema = z.object({
  street: z.string().min(1),
  zip: z.string().min(3),
  city: z.string().min(1),
  country: z.string().default('DE')
});

export const customerCreateSchema = z.object({
  companyName: z.string().optional(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: emailSchema.optional(),
  phone: z.string().optional(),
  address: addressSchema.optional(),
  notes: z.string().optional()
});

export const propertyCreateSchema = z.object({
  customerId: uuidSchema,
  name: z.string().min(1),
  address: addressSchema,
  accessNotes: z.string().optional()
});

export const assetCreateSchema = z.object({
  propertyId: uuidSchema,
  manufacturerId: uuidSchema.optional(),
  type: z.string().min(1),
  model: z.string().optional(),
  serialNumber: z.string().optional(),
  installationYear: z.number().int().min(1900).max(2100).optional(),
  notes: z.string().optional()
});

export const serviceCaseCreateSchema = z.object({
  customerId: uuidSchema,
  propertyId: uuidSchema.optional(),
  assetId: uuidSchema.optional(),
  title: z.string().min(1),
  description: z.string().min(1),
  priority: z.enum(['LOW','NORMAL','HIGH','EMERGENCY']).default('NORMAL'),
  source: z.enum(['PHONE','EMAIL','MANUAL','WHATSAPP','PORTAL']).default('MANUAL')
});

export const workOrderCreateSchema = z.object({
  serviceCaseId: uuidSchema,
  assignedUserId: uuidSchema.optional(),
  status: z.enum(['PLANNED','IN_PROGRESS','DONE','CANCELLED']).default('PLANNED'),
  summary: z.string().optional()
});

export const appointmentCreateSchema = z.object({
  workOrderId: uuidSchema,
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  status: z.enum(['PROPOSED','CONFIRMED','CANCELLED']).default('PROPOSED'),
  notes: z.string().optional()
});

export const materialCreateSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  unit: z.string().min(1),
  supplierId: uuidSchema.optional(),
  manufacturerId: uuidSchema.optional(),
  purchasePriceCents: z.number().int().nonnegative().optional(),
  salePriceCents: z.number().int().nonnegative().optional()
});
