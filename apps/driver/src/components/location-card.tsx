import { Card, Muted, Subtitle } from '@covery/mobile-core/react';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LiveMap } from '@/components/live-map';
import { useDriver } from '@/lib/driver';
import { theme } from '@/theme';

/** "hace 12 s", "hace 3 min"... */
export function agoText(at: number | null, now: number): string {
  if (!at) return 'todavía no';
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return `hace ${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`;
}

/** Reloj que avanza cada `ms` (para los textos "hace X s"). */
export function useNow(ms = 5_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/**
 * Mapa en vivo con la posición del repartidor (Inicio). Conectado: sigue cada
 * lectura del GPS y muestra cuándo se envió la última a COVERY. Desconectado:
 * una lectura puntual, que NO se envía a nadie.
 */
export function LocationCard() {
  const { online, position, lastSentAt, refreshPosition } = useDriver();
  const now = useNow();

  // Sin posición todavía (p. ej. desconectado): una lectura puntual.
  useEffect(() => {
    if (!position) void refreshPosition();
    // Solo al montar o al cambiar la conexión.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  return (
    <Card>
      <View style={styles.head}>
        <Subtitle>Tu ubicación</Subtitle>
        <View style={[styles.live, online ? styles.liveOn : styles.liveOff]}>
          <View style={[styles.liveDot, online && styles.liveDotOn]} />
          <Text style={[styles.liveText, online && styles.liveTextOn]}>{online ? 'EN VIVO' : 'SIN COMPARTIR'}</Text>
        </View>
      </View>
      {position ? (
        <LiveMap markers={[{ id: 'yo', kind: 'driver', point: position, label: 'Vos' }]} height={240} />
      ) : (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{online ? 'Esperando señal de GPS…' : 'Conectate o habilitá la ubicación para verte en el mapa.'}</Text>
        </View>
      )}
      {online ? (
        <Muted>
          GPS: {agoText(position?.at ?? null, now)} · enviada a COVERY: {agoText(lastSentAt, now)}
        </Muted>
      ) : (
        <Muted>Desconectado: tu ubicación se ve solo en este teléfono y no se comparte.</Muted>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  liveOn: { backgroundColor: theme.primary },
  liveOff: { backgroundColor: theme.mintStrong },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.muted },
  liveDotOn: { backgroundColor: theme.brandAccent },
  liveText: { fontSize: 11, fontWeight: '900', letterSpacing: 0.5, color: theme.muted },
  liveTextOn: { color: theme.primaryText },
  empty: {
    height: 160,
    borderRadius: 16,
    backgroundColor: theme.mint,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  emptyText: { color: theme.muted, textAlign: 'center', fontSize: 14 },
});
