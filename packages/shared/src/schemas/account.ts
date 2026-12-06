import { z } from 'zod';
import { MERCHANT_CATEGORIES, VEHICLE_TYPES } from '../roles.ts';
import { geoPoint, money, phone, uuid, visualReference } from './common.ts';

/** Lo único que un usuario puede editar de su perfil (igual que el GRANT por columna). */
export const updateProfileInput = z.object({
  fullName: z.string().trim().min(1).max(100).optional(),
  phone: phone.nullable().optional(),
});

export const requestDriverAccountInput = z.object({
  vehicleType: z.enum(VEHICLE_TYPES),
  zoneId: uuid,
});

export const requestMerchantAccountInput = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(MERCHANT_CATEGORIES),
  zoneId: uuid,
  location: geoPoint,
  visualReference,
});

/** Lo único que el dueño puede editar de su comercio (igual que el GRANT por columna). */
export const updateMerchantInput = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  prepTimeMinutes: z.number().int().min(1).max(240).optional(),
  visualReference: visualReference.optional(),
  isOpen: z.boolean().optional(),
});

export const productInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  price: money,
  isAvailable: z.boolean().default(true),
});

/** Banner promocional de un comercio (la imagen se sube aparte, al bucket `media`). */
export const bannerInput = z.object({
  title: z.string().trim().min(1).max(120).nullable().optional(),
  sortOrder: z.number().int().min(0).max(1000).default(0),
  isActive: z.boolean().default(true),
});

export const driverLocationInput = geoPoint;

// --- Admin ---

export const reviewDriverInput = z.object({
  driverId: uuid,
  status: z.enum(['approved', 'suspended']),
});

export const reviewMerchantInput = z.object({
  merchantId: uuid,
  status: z.enum(['approved', 'suspended']),
  commissionRate: z.number().min(0).max(100).optional(),
});

export const setProfileStatusInput = z.object({
  userId: uuid,
  status: z.enum(['active', 'suspended']),
});

export const settleDriverCashInput = z.object({
  driverId: uuid,
  amount: money.refine((n) => n > 0, { message: 'Debe ser mayor a 0' }),
});
