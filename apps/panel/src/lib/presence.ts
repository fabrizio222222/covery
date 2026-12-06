/**
 * Estado real de conexión de un repartidor, igual en todo el panel.
 *
 * `is_online` lo pone el repartidor al deslizar "Conectarse", pero si cierra
 * la app sin desconectarse queda en true. La app envía ubicación al menos
 * cada 60 s mientras está conectada, así que se cruza con la última ubicación:
 *   · live    → conectado y con ubicación de los últimos 3 minutos;
 *   · stale   → figura conectado pero hace más de 3 minutos que no reporta;
 *   · offline → desconectado.
 * Los avisos push de pedidos usan un criterio equivalente (10 min) en la base.
 */
export const LOCATION_FRESH_MS = 3 * 60 * 1000;

export type Presence = 'live' | 'stale' | 'offline';

export function driverPresence(isOnline: boolean, locationUpdatedAt: string | null, now: number): Presence {
  if (!isOnline) return 'offline';
  if (!locationUpdatedAt) return 'stale';
  return now - new Date(locationUpdatedAt).getTime() <= LOCATION_FRESH_MS ? 'live' : 'stale';
}

export const PRESENCE_LABEL: Record<Presence, string> = {
  live: 'Conectado · ubicación activa',
  stale: 'Conectado · sin señal',
  offline: 'Desconectado',
};

/** Clase del badge (ver globals.css). */
export const PRESENCE_BADGE: Record<Presence, string> = {
  live: 'badge-approved',
  stale: 'badge-pending',
  offline: 'badge-offline',
};

/** "hace 2 min", "hace 1 h"… para la última ubicación. */
export function agoLabel(iso: string | null, now: number): string {
  if (!iso) return 'sin ubicación';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `hace ${s} s`;
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  return `hace ${Math.floor(s / 86400)} d`;
}
