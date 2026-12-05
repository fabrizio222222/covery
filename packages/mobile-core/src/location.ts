/** Utilidades de ubicación del repartidor (puras). */

export interface Fix {
  lat: number;
  lng: number;
  /** epoch ms */
  at: number;
}

/** Distancia en metros (haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const LOCATION_POLICY = {
  /** Nunca más de un envío cada 10 s (la base además ignora < 3 s). */
  minIntervalMs: 10_000,
  /** Se envía si el repartidor se movió al menos 25 m... */
  minDistanceM: 25,
  /** ...o si pasó 1 minuto, para que el servidor sepa que sigue conectado. */
  heartbeatMs: 60_000,
} as const;

/** Decide si vale la pena enviar una nueva posición al servidor. */
export function shouldSendLocation(last: Fix | null, next: Fix, policy = LOCATION_POLICY): boolean {
  if (!Number.isFinite(next.lat) || !Number.isFinite(next.lng)) return false;
  if (!last) return true;
  const elapsed = next.at - last.at;
  if (elapsed < policy.minIntervalMs) return false;
  return distanceMeters(last, next) >= policy.minDistanceM || elapsed >= policy.heartbeatMs;
}

/** Link para abrir un punto en la app de mapas del teléfono (sin API key). */
export function mapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}
