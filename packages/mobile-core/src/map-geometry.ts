/**
 * Geometría de mapas de mosaicos (Web Mercator), pura y sin dependencias.
 * La usa el mapa en vivo de la app de repartidores.
 */
export interface LatLng {
  lat: number;
  lng: number;
}

export const TILE_SIZE = 256;

/** Grados → píxeles del "mundo" a un zoom dado. */
export function toWorldPixel({ lat, lng }: LatLng, zoom: number): { x: number; y: number } {
  const size = TILE_SIZE * 2 ** zoom;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
}

/** Píxeles del "mundo" → grados. */
export function fromWorldPixel(x: number, y: number, zoom: number): LatLng {
  const size = TILE_SIZE * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * y) / size;
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng: (x / size) * 360 - 180 };
}

/**
 * Centro y zoom para que entren todos los puntos en una vista de w×h px con
 * un margen. Con un solo punto devuelve `singleZoom`.
 */
export function fitBounds(
  points: readonly LatLng[],
  w: number,
  h: number,
  { padding = 48, minZoom = 3, maxZoom = 17, singleZoom = 16 } = {},
): { center: LatLng; zoom: number } | null {
  const valid = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (valid.length === 0 || w <= 0 || h <= 0) return null;
  const lats = valid.map((p) => p.lat);
  const lngs = valid.map((p) => p.lng);
  const sw = { lat: Math.min(...lats), lng: Math.min(...lngs) };
  const ne = { lat: Math.max(...lats), lng: Math.max(...lngs) };
  if (valid.length === 1 || (sw.lat === ne.lat && sw.lng === ne.lng)) {
    return { center: valid[0] as LatLng, zoom: Math.min(singleZoom, maxZoom) };
  }
  const a = toWorldPixel(sw, 0);
  const b = toWorldPixel(ne, 0);
  const spanX = Math.abs(b.x - a.x);
  const spanY = Math.abs(b.y - a.y);
  const fit = Math.min(
    Math.log2(Math.max(1, w - padding * 2) / Math.max(spanX, 1e-9)),
    Math.log2(Math.max(1, h - padding * 2) / Math.max(spanY, 1e-9)),
  );
  const zoom = Math.max(minZoom, Math.min(maxZoom, Math.floor(fit)));
  const center = fromWorldPixel((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
  return { center, zoom };
}
