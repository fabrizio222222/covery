import type { PaymentMethod } from '@covery/shared';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Datos del checkout que se arman en varias pantallas (dirección y método de
 * pago). Solo en memoria, igual que el carrito. No cambia lo que se envía a la
 * base: la dirección viaja como `visual_reference` y el pago como
 * CASH / TRANSFER_MP, exactamente como antes.
 */

export const ADDRESS_TYPES = [
  { value: 'HOUSE', label: 'Casa' },
  { value: 'APARTMENT', label: 'Departamento' },
  { value: 'OFFICE', label: 'Oficina' },
  { value: 'OTHER', label: 'Otro' },
] as const;
export type AddressType = (typeof ADDRESS_TYPES)[number]['value'];

export interface DeliveryAddress {
  lat: number;
  lng: number;
  /** Precisión del GPS en metros, si la ubicación vino del teléfono. */
  accuracy: number | null;
  type: AddressType;
  street: string;
  neighborhood: string;
  building: string;
  unit: string;
  accessCode: string;
  notes: string;
}

/** Lo que elige el cliente en la pantalla de pago. */
export type PaymentChoice = 'CASH' | 'CARD' | 'MERCADO_PAGO';

export const PAYMENT_CHOICES: Record<PaymentChoice, { label: string; detail: string; method: PaymentMethod }> = {
  CASH: { label: 'Efectivo', detail: 'Pagás al repartidor cuando recibís el pedido.', method: 'CASH' },
  // Mercado Pago acepta tarjetas de crédito y débito en su checkout.
  CARD: { label: 'Tarjeta de crédito o débito', detail: 'Se paga de forma segura en Mercado Pago.', method: 'TRANSFER_MP' },
  MERCADO_PAGO: { label: 'Mercado Pago', detail: 'Dinero en cuenta o medios guardados en tu Mercado Pago.', method: 'TRANSFER_MP' },
};

/** Límite de `visual_reference` en la base (CHECK 3..300). */
export const REFERENCE_MAX = 300;

/** Arma el texto que recibe el repartidor con todos los datos de la dirección. */
export function composeReference(a: DeliveryAddress): string {
  const type = ADDRESS_TYPES.find((t) => t.value === a.type)?.label ?? 'Dirección';
  const place = [a.street.trim(), a.neighborhood.trim()].filter(Boolean).join(', ');
  const parts = [
    `${type}: ${place}`,
    a.building.trim() && `Edificio ${a.building.trim()}`,
    a.unit.trim() && `Depto/piso ${a.unit.trim()}`,
    a.accessCode.trim() && `Código de acceso ${a.accessCode.trim()}`,
    a.notes.trim() && `Notas: ${a.notes.trim()}`,
  ].filter(Boolean);
  const text = parts.join(' · ').replace(/\s+/g, ' ');
  return text.length <= REFERENCE_MAX ? text : `${text.slice(0, REFERENCE_MAX - 1)}…`;
}

export function addressTitle(a: DeliveryAddress | null): string {
  if (!a) return 'Elegí dónde entregamos';
  return a.street.trim() || 'Punto marcado en el mapa';
}

interface CheckoutState {
  address: DeliveryAddress | null;
  setAddress: (a: DeliveryAddress) => void;
  payment: PaymentChoice | null;
  setPayment: (p: PaymentChoice) => void;
}

const CheckoutContext = createContext<CheckoutState | null>(null);

export function CheckoutProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<DeliveryAddress | null>(null);
  const [payment, setPayment] = useState<PaymentChoice | null>(null);
  const value = useMemo(() => ({ address, setAddress, payment, setPayment }), [address, payment]);
  return <CheckoutContext.Provider value={value}>{children}</CheckoutContext.Provider>;
}

export function useCheckout(): CheckoutState {
  const ctx = useContext(CheckoutContext);
  if (!ctx) throw new Error('useCheckout fuera de CheckoutProvider');
  return ctx;
}
