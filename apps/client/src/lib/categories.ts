import type { MerchantCategory } from '@covery/shared';

/** Rubros tal como los guarda la base (merchants.category). */
export const CATEGORIES: readonly { value: MerchantCategory; label: string; icon: string }[] = [
  { value: 'GASTRONOMY', label: 'Comida', icon: '🍔' },
  { value: 'MARKET', label: 'Almacén', icon: '🛒' },
  { value: 'PHARMACY', label: 'Farmacia', icon: '💊' },
];

export function categoryLabel(value: string): string {
  return CATEGORIES.find((c) => c.value === value)?.label ?? 'Comercio';
}
