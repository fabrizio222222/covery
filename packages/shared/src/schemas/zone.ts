import { z } from 'zod';
import { geoPoint } from './common.ts';

/**
 * Región de operación (Comarca Andina, con margen). Un punto fuera de este
 * rectángulo casi siempre es latitud y longitud invertidas. Mismo límite que
 * private.parse_zone_boundary en la base.
 */
export const OPERATING_REGION = { minLat: -43, maxLat: -41, minLng: -72.5, maxLng: -70.5 } as const;

export const ZONE_PROVINCES = ['Rio Negro', 'Chubut'] as const;

type Point = { lat: number; lng: number };

function inRegion(p: Point): boolean {
  const r = OPERATING_REGION;
  return p.lat >= r.minLat && p.lat <= r.maxLat && p.lng >= r.minLng && p.lng <= r.maxLng;
}

/** Vértices del polígono (sin repetir el primero al final). */
export const zoneBoundary = z
  .array(geoPoint)
  .min(3)
  .max(200)
  .refine((points) => points.every(inRegion), { message: 'Hay puntos fuera de la región (¿latitud y longitud invertidas?)' });

const fee = z.number().finite().min(0).max(1_000_000);

export const zoneFees = z.object({
  localBaseFee: fee,
  localPerKmFee: fee,
  interurbanBaseFee: fee,
  interurbanPerKmFee: fee,
  interurbanMinOrder: fee,
});

export const createZoneInput = zoneFees.extend({
  code: z.string().trim().regex(/^[A-Z0-9_]{2,40}$/, 'Usá mayúsculas, números y guion bajo (ej.: NODO_BOLSON)'),
  name: z.string().trim().min(2).max(100),
  province: z.enum(ZONE_PROVINCES),
  boundary: zoneBoundary,
});

export const updateZoneInput = zoneFees.extend({
  zoneId: z.uuid(),
  name: z.string().trim().min(2).max(100),
  /** undefined = conservar el polígono actual. */
  boundary: zoneBoundary.optional(),
  weatherSurchargeActive: z.boolean(),
  weatherSurchargeAmount: fee,
  isActive: z.boolean(),
});

/**
 * Interpreta el polígono escrito por el admin. Acepta:
 *  - una línea por vértice: "lat, lng" (también separados por ; o tabulación);
 *  - GeoJSON Polygon o Feature (por ejemplo, exportado de geojson.io).
 * Devuelve null si el texto no se puede interpretar.
 */
export function parseBoundaryText(text: string): Point[] | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed) as { type?: string; geometry?: unknown; coordinates?: unknown };
      const geometry = (json.type === 'Feature' ? json.geometry : json) as { type?: string; coordinates?: unknown };
      if (geometry?.type !== 'Polygon' || !Array.isArray(geometry.coordinates) || geometry.coordinates.length !== 1) {
        return null;
      }
      const ring = geometry.coordinates[0] as unknown[];
      const points = ring.map((pos) => {
        if (!Array.isArray(pos) || pos.length < 2 || typeof pos[0] !== 'number' || typeof pos[1] !== 'number') {
          throw new Error('posición inválida');
        }
        return { lat: pos[1], lng: pos[0] };
      });
      return dropClosingPoint(points);
    } catch {
      return null;
    }
  }

  const points: Point[] = [];
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(/[,;\t]/).map((p) => p.trim());
    if (parts.length !== 2) return null;
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    points.push({ lat, lng });
  }
  return dropClosingPoint(points);
}

function dropClosingPoint(points: Point[]): Point[] {
  const first = points[0];
  const last = points[points.length - 1];
  if (points.length > 1 && first && last && first.lat === last.lat && first.lng === last.lng) {
    return points.slice(0, -1);
  }
  return points;
}

/** GeoJSON Polygon cerrado ([lng, lat]) para la RPC de la base. */
export function toGeoJsonPolygon(points: Point[]) {
  const ring = points.map((p) => [p.lng, p.lat]);
  if (ring[0]) ring.push([...ring[0]]);
  return { type: 'Polygon' as const, coordinates: [ring] };
}

/** Texto editable ("lat, lng" por línea) a partir del GeoJSON guardado. */
export function boundaryToText(geojson: unknown): string {
  const coords = (geojson as { coordinates?: number[][][] } | null)?.coordinates?.[0];
  if (!coords) return '';
  return dropClosingPoint(coords.map(([lng, lat]) => ({ lat: lat ?? 0, lng: lng ?? 0 })))
    .map((p) => `${p.lat}, ${p.lng}`)
    .join('\n');
}
