import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { theme } from '@/theme';

/**
 * Mapa real (mosaicos de OpenStreetMap) que funciona igual en web, iOS y
 * Android, sin claves ni módulos nativos. Se arrastra para mover el mapa; el
 * pin queda fijo en el centro y marca el punto de entrega.
 *
 * Producción: tile.openstreetmap.org es para uso liviano y pide atribución
 * (incluida abajo a la derecha). Con mucho tráfico, cambiá TILE_URL por un
 * proveedor de mosaicos con plan propio.
 */
const TILE_URL = (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
const TILE = 256;
const MIN_ZOOM = 12;
const MAX_ZOOM = 19;

export interface LatLng {
  lat: number;
  lng: number;
}

// Proyección Web Mercator: grados <-> píxeles del mundo a un zoom dado.
function toPixel({ lat, lng }: LatLng, z: number) {
  const size = TILE * 2 ** z;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
}
function toLatLng(x: number, y: number, z: number): LatLng {
  const size = TILE * 2 ** z;
  const lng = (x / size) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / size;
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng };
}

export function OsmMap({
  center,
  onCenterChange,
  height = 260,
  interactive = true,
  initialZoom = 16,
}: {
  center: LatLng;
  /** Se llama al soltar el mapa con el nuevo punto del pin. */
  onCenterChange?: (c: LatLng) => void;
  height?: number;
  interactive?: boolean;
  initialZoom?: number;
}) {
  const [size, setSize] = useState({ w: 0, h: height });
  const [zoom, setZoom] = useState(initialZoom);
  const [view, setView] = useState<LatLng>(center);

  // Si el padre cambia el centro (p. ej. "usar mi ubicación"), el mapa lo sigue.
  useEffect(() => {
    setView(center);
  }, [center.lat, center.lng]);

  // Refs para que el PanResponder (creado una vez) lea siempre lo último.
  const live = useRef({ view, zoom, onCenterChange });
  live.current = { view, zoom, onCenterChange };
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => interactive,
        onStartShouldSetPanResponderCapture: () => interactive,
        onMoveShouldSetPanResponder: () => interactive,
        onMoveShouldSetPanResponderCapture: () => interactive,
        // Mientras se arrastra el mapa, el scroll de la pantalla no lo interrumpe.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          dragStart.current = toPixel(live.current.view, live.current.zoom);
        },
        onPanResponderMove: (_e, g) => {
          if (!dragStart.current) return;
          setView(toLatLng(dragStart.current.x - g.dx, dragStart.current.y - g.dy, live.current.zoom));
        },
        onPanResponderRelease: (_e, g) => {
          if (!dragStart.current) return;
          const next = toLatLng(dragStart.current.x - g.dx, dragStart.current.y - g.dy, live.current.zoom);
          dragStart.current = null;
          live.current.onCenterChange?.(next);
        },
        onPanResponderTerminate: () => {
          dragStart.current = null;
        },
      }),
    [interactive],
  );

  const tiles = useMemo(() => {
    if (!size.w) return [];
    const c = toPixel(view, zoom);
    const left = c.x - size.w / 2;
    const top = c.y - size.h / 2;
    const count = 2 ** zoom;
    const out: { key: string; uri: string; x: number; y: number }[] = [];
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + size.w) / TILE); tx++) {
      for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + size.h) / TILE); ty++) {
        if (ty < 0 || ty >= count) continue;
        const wrapped = ((tx % count) + count) % count;
        out.push({ key: `${zoom}/${tx}/${ty}`, uri: TILE_URL(zoom, wrapped, ty), x: tx * TILE - left, y: ty * TILE - top });
      }
    }
    return out;
  }, [view, zoom, size]);

  const onLayout = (e: LayoutChangeEvent) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  return (
    <View style={[styles.frame, { height }]} onLayout={onLayout}>
      <View style={StyleSheet.absoluteFill} {...(interactive ? pan.panHandlers : {})}>
        {tiles.map((t) => (
          <Image key={t.key} source={{ uri: t.uri }} style={[styles.tile, { left: t.x, top: t.y }]} />
        ))}
      </View>

      {/* Pin fijo en el centro: la punta marca el punto de entrega. */}
      <View style={styles.pinWrap}>
        <View style={styles.pinHead}>
          <View style={styles.pinDot} />
        </View>
        <View style={styles.pinTail} />
      </View>

      {interactive ? (
        <View style={styles.zoomCol}>
          <ZoomButton label="+" onPress={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))} />
          <ZoomButton label="−" onPress={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))} />
        </View>
      ) : null}

      <Pressable
        style={styles.attribution}
        accessibilityRole="link"
        onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}
      >
        <Text style={styles.attributionText}>© OpenStreetMap</Text>
      </Pressable>
    </View>
  );
}

function ZoomButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label === '+' ? 'Acercar' : 'Alejar'}
      onPress={onPress}
      style={({ pressed }) => [styles.zoomBtn, pressed && { opacity: 0.7 }]}
    >
      <Text style={styles.zoomText}>{label}</Text>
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
    userSelect: 'none',
  },
  tile: { position: 'absolute', width: TILE, height: TILE },
  pinWrap: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 30,
    height: 42,
    marginLeft: -15,
    marginTop: -42,
    alignItems: 'center',
    pointerEvents: 'none',
  },
  pinHead: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: theme.primary,
    borderWidth: 3,
    borderColor: theme.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.card },
  pinTail: {
    width: 0,
    height: 0,
    marginTop: -2,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderTopWidth: 12,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: theme.primary,
  },
  zoomCol: { position: 'absolute', right: 10, top: 10, gap: 6 },
  zoomBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: theme.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.border,
  },
  zoomText: { fontSize: 20, fontWeight: '700', color: theme.primary },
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
