/**
 * Roles y estados de cuenta. Espejo de los CHECK de la base
 * (supabase/migrations/20261127000000_initial_schema.sql).
 *
 * IMPORTANTE: esto sirve para la interfaz (qué pantallas mostrar). La
 * autorización real la hacen RLS y las funciones RPC en la base.
 */
export const ROLES = ['client', 'driver', 'merchant', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const ACCOUNT_STATUSES = ['active', 'suspended'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** Estado de aprobación de repartidores y comercios. */
export const APPROVAL_STATUSES = ['pending', 'approved', 'suspended'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const VEHICLE_TYPES = ['MOTO', 'AUTO', 'BICI'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const MERCHANT_CATEGORIES = ['GASTRONOMY', 'MARKET', 'PHARMACY'] as const;
export type MerchantCategory = (typeof MERCHANT_CATEGORIES)[number];

/** Sección del panel web a la que accede cada rol. */
export const PANEL_SECTION_BY_ROLE: Readonly<Partial<Record<Role, 'admin' | 'merchant'>>> = {
  admin: 'admin',
  merchant: 'merchant',
};
