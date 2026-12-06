import Constants from 'expo-constants';

/**
 * Mosaicos del mapa del repartidor: proveedores libres de OpenStreetMap, sin
 * API key.
 *
 * Por qué los encabezados: los servidores comunitarios de OSM bloquean (403
 * "Access blocked") a las apps que no se identifican. React Native en Android
 * pide las imágenes con el User-Agent genérico "okhttp/x.y", que está
 * bloqueado. Mandamos un User-Agent propio de la app y un Referer con una URL
 * de contacto, como pide la política de uso de mosaicos de OSM.
 *
 * Estos servidores son voluntarios y pensados para uso moderado. Con muchos
 * repartidores conectados a la vez, conviene pasar a un proveedor con plan
 * propio (o un servidor de mosaicos propio) cambiando TILE_PROVIDERS.
 */

/** URL de contacto del proyecto (se envía como Referer y dentro del User-Agent). */
export const MAP_CONTACT_URL = (process.env.EXPO_PUBLIC_MAP_CONTACT_URL || 'https://covery.app').replace(/\/+$/, '');

const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';

export const TILE_HEADERS: Record<string, string> = {
  'User-Agent': `COVERYRepartidor/${APP_VERSION} (+${MAP_CONTACT_URL}; Expo React Native)`,
  Referer: `${MAP_CONTACT_URL}/`,
};

export interface TileProvider {
  id: string;
  maxZoom: number;
  url: (z: number, x: number, y: number) => string;
  /** Texto corto de atribución (obligatoria) y enlace a sus créditos. */
  attribution: string;
  attributionUrl: string;
}

/** Subdominio estable por tesela: reparte la carga y aprovecha la caché. */
const sub = (x: number, y: number, list: readonly string[]) => list[(x + y) % list.length]!;

export const TILE_PROVIDERS: readonly TileProvider[] = [
  {
    // Estilo Humanitarian (HOT), servido por OpenStreetMap Francia: claro,
    // con vegetación en verdes suaves, combina con la paleta de COVERY.
    id: 'osm-hot',
    maxZoom: 19,
    url: (z, x, y) => `https://${sub(x, y, ['a', 'b', 'c'])}.tile.openstreetmap.fr/hot/${z}/${x}/${y}.png`,
    attribution: '© OpenStreetMap · HOT · OSM France',
    attributionUrl: 'https://www.openstreetmap.org/copyright',
  },
  {
    // Respaldo: el mapa estándar de openstreetmap.org (si una tesela HOT falla).
    id: 'osm',
    maxZoom: 19,
    url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    attribution: '© OpenStreetMap',
    attributionUrl: 'https://www.openstreetmap.org/copyright',
  },
];
