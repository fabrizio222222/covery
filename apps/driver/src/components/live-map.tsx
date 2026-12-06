import { fitBounds, fromWorldPixel, TILE_SIZE, toWorldPixel, type LatLng } from '@covery/mobile-core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { TILE_HEADERS, TILE_PROVIDERS } from '@/lib/map-tiles';
import { theme } from '@/theme';

/**
 * Mapa en vivo del repartidor: mosaicos libres de OpenStreetMap (sin API key,
 * ver lib/map-tiles.ts) dibujados con componentes de React Native. Funciona
 * en Expo Go (iOS y Android) sin claves ni módulos nativos.
 *
 *  - Encuadra solo todos los marcadores y los sigue mientras se mueven.
 *  - Si el repartidor arrastra o hace zoom, deja de seguir; "Centrar" vuelve.
 *  - `route` dibuja una línea recta punteada (no es el recorrido por calles:
 *    para eso está "Cómo llegar", que abre la app de mapas del teléfono).
 *
 * Cada tesela se pide con User-Agent y Referer identificatorios (sin ellos,
 * OSM responde 403 "Access blocked" en Android). Si una tesela falla con el
 * proveedor principal, se reintenta con el siguiente de TILE_PROVIDERS.
 * La atribución (obligatoria) va abajo a la derecha.
 */
const MIN_ZOOM = 3;
const MAX_ZOOM = 18;
const DOT_GAP = 12;

export type MarkerKind = 'driver' | 'merchant' | 'client';

export interface MapMarker {
  id: string;
  kind: MarkerKind;
  point: LatLng;
  /** Texto accesible (y etiqueta corta en el mapa). */
  label: string;
}

const FALLBACK_CENTER: LatLng = { lat: -41.964, lng: -71.533 }; // El Bolsón

export function LiveMap({
  markers,
  route,
  height = 280,
  fill = false,
  recenterKey,
  controlsTop = 10,
  padding,
  attributionBottom = 0,
}: {
  markers: MapMarker[];
  /** Línea punteada desde/hasta (p. ej. repartidor → próximo destino). */
  route?: [LatLng, LatLng] | null;
  height?: number;
  /** Ocupa todo el contenedor, sin bordes (mapa de fondo de Inicio). */
  fill?: boolean;
  /** Cada vez que cambia, vuelve a centrar y seguir (botón externo). */
  recenterKey?: number;
  /** Distancia desde arriba de los controles (+/−, Centrar). */
  controlsTop?: number;
  /** Márgenes para encuadrar (p. ej. dejar libre la hoja inferior). */
  padding?: { top: number; bottom: number; side: number };
  /** Sube la atribución de OSM (obligatoria) para que no la tape la hoja inferior. */
  attributionBottom?: number;
}) {
  const [size, setSize] = useState({ w: 0, h: height });
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    if (recenterKey !== undefined) setFollow(true);
  }, [recenterKey]);
  // Proveedor usado por cada tesela (índice en TILE_PROVIDERS); sube al fallar.
  const [tileLevel, setTileLevel] = useState<Record<string, number>>({});
  const [view, setView] = useState<{ center: LatLng; zoom: number }>({
    center: markers[0]?.point ?? FALLBACK_CENTER,
    zoom: 15,
  });

  // Seguimiento: mientras `follow` esté activo, encuadrar todos los marcadores
  // cada vez que cambian (p. ej. llega una nueva posición del GPS).
  const markersKey = markers.map((m) => `${m.id}:${m.point.lat.toFixed(6)},${m.point.lng.toFixed(6)}`).join('|');
  useEffect(() => {
    if (!follow || !size.w) return;
    // Se encuadra en el área libre (sin barra superior ni hoja inferior) y se
    // corre el centro para que los puntos queden en el medio de esa área.
    const pad = padding ?? { top: 44, bottom: 44, side: 44 };
    const fit = fitBounds(
      markers.map((m) => m.point),
      Math.max(80, size.w - pad.side * 2),
      Math.max(80, size.h - pad.top - pad.bottom),
      { padding: 0, maxZoom: 17, singleZoom: 16 },
    );
    if (fit) {
      const c = toWorldPixel(fit.center, fit.zoom);
      setView({ zoom: fit.zoom, center: fromWorldPixel(c.x, c.y + (pad.bottom - pad.top) / 2, fit.zoom) });
    }
  }, [follow, markersKey, size.w, size.h, padding?.top, padding?.bottom, padding?.side]);

  const live = useRef(view);
  live.current = view;
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dx) + Math.abs(g.dy) > 4,
        // Mientras se arrastra el mapa, el scroll de la pantalla no lo interrumpe.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          dragStart.current = toWorldPixel(live.current.center, live.current.zoom);
        },
        onPanResponderMove: (_e, g) => {
          if (!dragStart.current) return;
          if (Math.abs(g.dx) + Math.abs(g.dy) > 4) setFollow(false);
          const z = live.current.zoom;
          setView({ zoom: z, center: fromWorldPixel(dragStart.current.x - g.dx, dragStart.current.y - g.dy, z) });
        },
        onPanResponderRelease: () => {
          dragStart.current = null;
        },
        onPanResponderTerminate: () => {
          dragStart.current = null;
        },
      }),
    [],
  );

  const origin = useMemo(() => {
    const c = toWorldPixel(view.center, view.zoom);
    return { left: c.x - size.w / 2, top: c.y - size.h / 2 };
  }, [view, size]);

  const tiles = useMemo(() => {
    if (!size.w) return [];
    const count = 2 ** view.zoom;
    const out: { key: string; id: string; level: number; uri: string; x: number; y: number }[] = [];
    for (let tx = Math.floor(origin.left / TILE_SIZE); tx <= Math.floor((origin.left + size.w) / TILE_SIZE); tx++) {
      for (let ty = Math.floor(origin.top / TILE_SIZE); ty <= Math.floor((origin.top + size.h) / TILE_SIZE); ty++) {
        if (ty < 0 || ty >= count) continue;
        const wrapped = ((tx % count) + count) % count;
        const id = `${view.zoom}/${wrapped}/${ty}`;
        const level = tileLevel[id] ?? 0;
        const provider = TILE_PROVIDERS[level];
        if (!provider) continue; // Falló con todos los proveedores.
        out.push({
          key: `${view.zoom}/${tx}/${ty}/${provider.id}`,
          id,
          level,
          uri: provider.url(view.zoom, wrapped, ty),
          x: tx * TILE_SIZE - origin.left,
          y: ty * TILE_SIZE - origin.top,
        });
      }
    }
    return out;
  }, [view.zoom, origin, size, tileLevel]);

  const failTile = (id: string, level: number) =>
    setTileLevel((cur) => ((cur[id] ?? 0) === level ? { ...cur, [id]: level + 1 } : cur));

  // Sin ninguna tesela dibujable (sin conexión o proveedores caídos): aviso.
  const mapUnavailable = size.w > 0 && tiles.length === 0;
  // Teselas que fallaron (p. ej. sin señal): se vuelven a pedir cada 20 s.
  const hasFailures = Object.keys(tileLevel).length > 0;
  useEffect(() => {
    if (!hasFailures) return;
    const t = setTimeout(() => setTileLevel({}), 20_000);
    return () => clearTimeout(t);
  }, [hasFailures, tileLevel]);
  const attributions = [...new Set(tiles.map((t) => t.level))].sort().map((l) => TILE_PROVIDERS[l]!);
  const attribution = attributions[0] ?? TILE_PROVIDERS[0]!;

  const screen = (p: LatLng) => {
    const w = toWorldPixel(p, view.zoom);
    return { x: w.x - origin.left, y: w.y - origin.top };
  };

  // Línea punteada (puntos cada DOT_GAP px) entre los extremos de `route`.
  const dots = useMemo(() => {
    if (!route || !size.w) return [];
    const a = screen(route[0]);
    const b = screen(route[1]);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.min(400, Math.floor(len / DOT_GAP));
    const out: { x: number; y: number }[] = [];
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      if (x >= -4 && y >= -4 && x <= size.w + 4 && y <= size.h + 4) out.push({ x, y });
    }
    return out;
    // screen depende de view/origin, ya incluidos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.[0].lat, route?.[0].lng, route?.[1].lat, route?.[1].lng, origin, view.zoom, size]);

  const zoomBy = (d: number) => {
    setFollow(false);
    setView((v) => ({ center: v.center, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom + d)) }));
  };

  const onLayout = (e: LayoutChangeEvent) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  return (
    <View
      style={fill ? styles.fill : [styles.frame, { height }]}
      onLayout={onLayout}
      accessible
      accessibilityLabel={`Mapa: ${markers.map((m) => m.label).join(', ') || 'sin ubicación todavía'}`}
    >
      <View style={StyleSheet.absoluteFill} {...pan.panHandlers}>
        {tiles.map((t) => (
          <Image
            key={t.key}
            source={{ uri: t.uri, headers: TILE_HEADERS }}
            style={[styles.tile, { left: t.x, top: t.y }]}
            onError={() => failTile(t.id, t.level)}
          />
        ))}
        {/* Velo verde COVERY muy suave: integra el mapa base con la paleta de la app. */}
        <View style={styles.tint} />
        {dots.map((d, i) => (
          <View key={i} style={[styles.dot, { left: d.x - 3, top: d.y - 3 }]} />
        ))}
        {markers.map((m) => {
          const p = screen(m.point);
          if (p.x < -30 || p.y < -30 || p.x > size.w + 30 || p.y > size.h + 30) return null;
          return <Marker key={m.id} kind={m.kind} label={m.label} x={p.x} y={p.y} />;
        })}
      </View>

      <View style={[styles.controls, { top: controlsTop }]}>
        <MapButton label="+" a11y="Acercar" onPress={() => zoomBy(1)} />
        <MapButton label="−" a11y="Alejar" onPress={() => zoomBy(-1)} />
      </View>

      {!follow ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver a centrar el mapa"
          onPress={() => setFollow(true)}
          style={({ pressed }) => [styles.recenter, { top: controlsTop }, pressed && { opacity: 0.8 }]}
        >
          <Text style={styles.recenterText}>◎ Centrar</Text>
        </Pressable>
      ) : null}

      <Pressable
        style={[styles.attribution, { bottom: attributionBottom }, attributionBottom > 0 && { borderRadius: 6, right: 8 }]}
        accessibilityRole="link"
        onPress={() => void Linking.openURL(attribution.attributionUrl)}
      >
        <Text style={styles.attributionText}>{attributions.map((a) => a.attribution).join(' · ') || attribution.attribution}</Text>
      </Pressable>

      {mapUnavailable ? (
        <View style={styles.offline}>
          <Text style={styles.offlineText}>No pudimos cargar el mapa. Tu ubicación se sigue enviando.</Text>
        </View>
      ) : null}
    </View>
  );
}

function Marker({ kind, label, x, y }: { kind: MarkerKind; label: string; x: number; y: number }) {
  if (kind === 'driver') {
    return (
      <View style={[styles.driverWrap, { left: x - 18, top: y - 18 }]}>
        <View style={styles.driverHalo} />
        <View style={styles.driverDot} />
      </View>
    );
  }
  const isMerchant = kind === 'merchant';
  return (
    <View style={[styles.pinWrap, { left: x - 16, top: y - 40 }]}>
      <View style={[styles.pinHead, isMerchant ? styles.pinMerchant : styles.pinClient]}>
        <Text style={styles.pinText}>{isMerchant ? 'C' : 'E'}</Text>
      </View>
      <View style={[styles.pinTail, { borderTopColor: isMerchant ? theme.accent : theme.warn }]} />
      <Text style={styles.pinLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function MapButton({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      style={({ pressed }) => [styles.btn, pressed && { opacity: 0.7 }]}
    >
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    borderRadius: 16,
    backgroundColor: theme.mintStrong,
    borderWidth: 1,
    borderColor: theme.border,
  },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, overflow: 'hidden', backgroundColor: theme.mintStrong },
  tile: { position: 'absolute', width: TILE_SIZE, height: TILE_SIZE },
  tint: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(20, 83, 45, 0.05)', pointerEvents: 'none' },
  offline: {
    position: 'absolute',
    alignSelf: 'center',
    top: '45%',
    marginHorizontal: 24,
    backgroundColor: theme.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    pointerEvents: 'none',
  },
  offlineText: { fontSize: 13, fontWeight: '700', color: theme.primaryDark, textAlign: 'center' },
  dot: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: theme.primary, opacity: 0.85 },

  driverWrap: { position: 'absolute', width: 36, height: 36, alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
  driverHalo: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.brandAccent,
    opacity: 0.35,
  },
  driverDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.card,
  },

  pinWrap: { position: 'absolute', width: 32, alignItems: 'center', overflow: 'visible', pointerEvents: 'none' },
  pinHead: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: theme.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinMerchant: { backgroundColor: theme.accent },
  pinClient: { backgroundColor: theme.warn },
  pinText: { color: theme.primaryText, fontWeight: '900', fontSize: 14 },
  pinTail: {
    width: 0,
    height: 0,
    marginTop: -2,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 10,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  pinLabel: {
    position: 'absolute',
    top: 44,
    width: 110,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '800',
    color: theme.primaryDark,
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: 6,
    overflow: 'hidden',
    paddingHorizontal: 4,
  },

  controls: { position: 'absolute', right: 10, top: 10, gap: 6 },
  btn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: theme.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.border,
  },
  btnText: { fontSize: 20, fontWeight: '700', color: theme.primary },
  recenter: {
    position: 'absolute',
    left: 10,
    top: 10,
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  recenterText: { color: theme.primaryText, fontWeight: '800', fontSize: 13 },
  attribution: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderTopLeftRadius: 6,
  },
  attributionText: { fontSize: 11, color: theme.text },
});
