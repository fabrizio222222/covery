/**
 * Billetera del repartidor (cálculos puros sobre datos reales del backend):
 *  - entregas: vista driver_order_history (status DELIVERED, delivered_at);
 *  - rendiciones: RPC driver_cash_settlements (admin_settle_driver_cash).
 *
 * Importante: el backend no registra qué parte del envío le corresponde al
 * repartidor. `fees` es la suma de las TARIFAS DE ENVÍO de sus entregas, no
 * una ganancia neta calculada.
 *
 * Los montos se suman en centavos (enteros) para no arrastrar errores.
 */
export interface WalletDelivery {
  id: string;
  merchant_id: string;
  delivery_fee: number | string;
  total_amount: number | string;
  payment_method: 'CASH' | 'TRANSFER_MP' | string;
  delivered_at: string;
}

export interface WalletSettlement {
  settled_at: string;
  amount: number | string;
}

export interface WalletTotals {
  deliveries: number;
  /** Suma de tarifas de envío de las entregas. */
  fees: number;
  /** Pedidos en efectivo: lo que cobró y sumó a su efectivo en mano. */
  cashOrders: number;
  cashCollected: number;
  /** Pedidos ya pagados con Mercado Pago (no cobró nada en mano). */
  mpOrders: number;
  mpTotal: number;
  /** Efectivo rendido a COVERY en el período. */
  settled: number;
  settlements: number;
}

export interface WalletDay extends WalletTotals {
  /** AAAA-MM-DD (día local). */
  key: string;
  items: WalletDelivery[];
  settlementItems: WalletSettlement[];
}

export interface WalletSummary {
  totals: WalletTotals;
  /** Días con entregas o rendiciones, del más reciente al más viejo. */
  days: WalletDay[];
}

const cents = (v: number | string): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Día local del dispositivo (AAAA-MM-DD). */
export function localDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Inicio (incluido) y fin (excluido) de un mes local. month: 0-11. */
export function monthRange(year: number, month: number): { from: Date; to: Date } {
  return { from: new Date(year, month, 1), to: new Date(year, month + 1, 1) };
}

function emptyCents() {
  return { deliveries: 0, fees: 0, cashOrders: 0, cashCollected: 0, mpOrders: 0, mpTotal: 0, settled: 0, settlements: 0 };
}

function toPesos(t: ReturnType<typeof emptyCents>): WalletTotals {
  return { ...t, fees: t.fees / 100, cashCollected: t.cashCollected / 100, mpTotal: t.mpTotal / 100, settled: t.settled / 100 };
}

export function summarizeWallet(
  deliveries: readonly WalletDelivery[],
  settlements: readonly WalletSettlement[],
  dayKey: (iso: string) => string = localDayKey,
): WalletSummary {
  const total = emptyCents();
  const days = new Map<string, { t: ReturnType<typeof emptyCents>; items: WalletDelivery[]; settlementItems: WalletSettlement[] }>();
  const day = (key: string) => {
    let d = days.get(key);
    if (!d) days.set(key, (d = { t: emptyCents(), items: [], settlementItems: [] }));
    return d;
  };

  for (const o of deliveries) {
    if (!o.delivered_at) continue;
    const d = day(dayKey(o.delivered_at));
    for (const t of [total, d.t]) {
      t.deliveries += 1;
      t.fees += cents(o.delivery_fee);
      if (o.payment_method === 'CASH') {
        t.cashOrders += 1;
        t.cashCollected += cents(o.total_amount);
      } else {
        t.mpOrders += 1;
        t.mpTotal += cents(o.total_amount);
      }
    }
    d.items.push(o);
  }

  for (const s of settlements) {
    const d = day(dayKey(s.settled_at));
    for (const t of [total, d.t]) {
      t.settlements += 1;
      t.settled += cents(s.amount);
    }
    d.settlementItems.push(s);
  }

  const out: WalletDay[] = [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([key, d]) => ({
      key,
      ...toPesos(d.t),
      items: [...d.items].sort((a, b) => b.delivered_at.localeCompare(a.delivered_at)),
      settlementItems: d.settlementItems,
    }));

  return { totals: toPesos(total), days: out };
}

/** Estado del efectivo en mano frente al límite. */
export function cashStatus(cashOnHand: number, cashLimit: number) {
  const remaining = Math.max(0, Math.round((cashLimit - cashOnHand) * 100) / 100);
  const ratio = cashLimit > 0 ? Math.min(1, Math.max(0, cashOnHand / cashLimit)) : 1;
  return { remaining, ratio, atLimit: cashOnHand >= cashLimit, nearLimit: ratio >= 0.8 };
}
