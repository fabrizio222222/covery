import { distanceMeters, formatMoney, friendlyMessage, ORDER_STATUS_LABEL } from '@covery/mobile-core';
import { useRemoteData, useSession } from '@covery/mobile-core/react';
import type { OrderStatus } from '@covery/shared';
import { router } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DriverDrawer } from '@/components/driver-drawer';
import { LiveMap, type MapMarker } from '@/components/live-map';
import { agoText, useNow } from '@/components/location-card';
import { SwipeToConfirm } from '@/components/swipe-to-confirm';
import { useDriver } from '@/lib/driver';
import { theme } from '@/theme';

interface ActiveOrderSummary {
  order_id: string;
  status: OrderStatus;
  merchant_name: string;
  merchant_lat: number;
  merchant_lng: number;
  delivery_lat: number;
  delivery_lng: number;
}

/**
 * Inicio del repartidor: mapa en vivo a pantalla completa, barra superior
 * flotante (menú · estado · centrar) y hoja inferior con el control para
 * conectarse o desconectarse. La conexión y el envío de ubicación son los
 * de siempre (DriverProvider → driver_set_online / driver_update_location).
 */
export default function Inicio() {
  const { supabase } = useSession();
  const insets = useSafeAreaInsets();
  const { driver, online, position, lastSentAt, locationProblem, setOnline, refreshPosition } = useDriver();
  const now = useNow();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [recenterKey, setRecenterKey] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(260);
  const [toggling, setToggling] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const active = useRemoteData(
    async () => {
      const { data, error } = await supabase.rpc('driver_get_active_order');
      if (error) throw error;
      return ((data as ActiveOrderSummary[] | null) ?? [])[0] ?? null;
    },
    { intervalMs: 15_000 },
  );

  // Cantidad de pedidos listos en la zona (solo conectado y sin entrega en curso).
  const available = useRemoteData(
    async () => {
      const { data, error } = await supabase.rpc('driver_list_available_orders');
      if (error) throw error;
      return ((data as unknown[] | null) ?? []).length;
    },
    { enabled: online && !active.data, intervalMs: 15_000 },
  );

  const toggle = useCallback(async () => {
    setMessage(null);
    setToggling(true);
    const error = await setOnline(!online);
    setToggling(false);
    if (error) setMessage(error);
    else setRecenterKey((k) => k + 1);
  }, [online, setOnline]);

  const recenter = () => {
    if (!position) void refreshPosition();
    setRecenterKey((k) => k + 1);
  };

  // Marcadores: el repartidor y, si hay entrega en curso, su próximo destino.
  const order = active.data ?? null;
  const pickedUp = order?.status === 'PICKED_UP';
  const markers: MapMarker[] = [];
  let route: [{ lat: number; lng: number }, { lat: number; lng: number }] | null = null;
  let distanceText: string | null = null;
  if (order) {
    const merchant = { lat: order.merchant_lat, lng: order.merchant_lng };
    const client = { lat: order.delivery_lat, lng: order.delivery_lng };
    const target = pickedUp ? client : merchant;
    if (!pickedUp) markers.push({ id: 'merchant', kind: 'merchant', point: merchant, label: order.merchant_name });
    markers.push({ id: 'client', kind: 'client', point: client, label: 'Entrega' });
    if (position) {
      route = [position, target];
      const m = distanceMeters(position, target);
      distanceText = m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
    }
  }
  if (position) markers.push({ id: 'yo', kind: 'driver', point: position, label: 'Vos' });

  const topBarHeight = insets.top + 64;

  return (
    <View style={styles.root}>
      <LiveMap
        fill
        markers={markers}
        route={route}
        recenterKey={recenterKey}
        controlsTop={topBarHeight + 8}
        padding={{ top: topBarHeight + 24, bottom: sheetHeight + 24, side: 40 }}
        attributionBottom={sheetHeight + 8}
      />

      {!position ? (
        <View style={[styles.noGps, { top: topBarHeight + 8 }]}>
          <Text style={styles.noGpsText}>
            {online ? 'Esperando señal de GPS…' : 'Tu ubicación aparece acá al habilitar el GPS.'}
          </Text>
        </View>
      ) : null}

      {/* Barra superior flotante */}
      <View style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
        <RoundButton a11y="Abrir menú" onPress={() => setDrawerOpen(true)}>
          <View style={styles.burger}>
            <View style={styles.burgerLine} />
            <View style={styles.burgerLine} />
            <View style={styles.burgerLine} />
          </View>
        </RoundButton>
        <View style={[styles.pill, online ? styles.pillOn : styles.pillOff]} accessibilityRole="text">
          <View style={[styles.pillDot, online && styles.pillDotOn]} />
          <Text style={[styles.pillText, online && styles.pillTextOn]}>{online ? 'Conectado' : 'Desconectado'}</Text>
        </View>
        <RoundButton a11y="Centrar en mi ubicación" onPress={recenter}>
          <View style={styles.locate}>
            <View style={styles.locateDot} />
          </View>
        </RoundButton>
      </View>

      {/* Hoja inferior */}
      <View
        style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
        onLayout={(e) => setSheetHeight(e.nativeEvent.layout.height)}
      >
        <View style={styles.handle} />
        <Text style={styles.title}>{online ? 'Estás conectado' : 'Estás desconectado'}</Text>
        <Text style={styles.subtitle}>
          {online
            ? `Recibiendo pedidos · ubicación enviada ${agoText(lastSentAt, now)}`
            : 'Conectate para recibir pedidos. Compartimos tu ubicación solo mientras estás conectado.'}
        </Text>

        {message ? (
          <View style={[styles.notice, styles.noticeError]}>
            <Text style={styles.noticeErrorText}>{message}</Text>
            {message.includes('Ajustes') ? (
              <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button">
                <Text style={styles.noticeLink}>Abrir Ajustes</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {online && locationProblem ? (
          <View style={[styles.notice, styles.noticeWarn]}>
            <Text style={styles.noticeWarnText}>{locationProblem}</Text>
          </View>
        ) : null}
        {active.error && !order ? (
          <View style={[styles.notice, styles.noticeError]}>
            <Text style={styles.noticeErrorText}>{friendlyMessage(active.error)}</Text>
          </View>
        ) : null}

        {order ? (
          <Pressable
            style={({ pressed }) => [styles.orderCard, pressed && { opacity: 0.85 }]}
            onPress={() => router.push('/pedido-activo')}
            accessibilityRole="button"
            accessibilityLabel={`Entrega en curso: ${order.merchant_name}. Abrir`}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.orderLabel}>{pickedUp ? 'HACIA EL CLIENTE' : 'HACIA EL COMERCIO'}</Text>
              <Text style={styles.orderTitle} numberOfLines={1}>
                {order.merchant_name}
              </Text>
              <Text style={styles.orderMeta}>
                {ORDER_STATUS_LABEL[order.status]}
                {distanceText ? ` · a ${distanceText}` : ''}
              </Text>
            </View>
            <Text style={styles.orderGo}>Abrir ›</Text>
          </Pressable>
        ) : online ? (
          <Pressable
            style={({ pressed }) => [styles.availableRow, pressed && { opacity: 0.8 }]}
            onPress={() => router.push('/disponibles')}
            accessibilityRole="button"
          >
            <Text style={styles.availableText}>Pedidos disponibles en tu zona</Text>
            <View style={styles.count}>
              <Text style={styles.countText}>{available.data ?? '…'}</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ) : null}

        <SwipeToConfirm
          label={online ? 'Deslizá para desconectarte' : 'Deslizá para conectarte'}
          busyLabel={online ? 'Desconectando…' : 'Conectando…'}
          variant={online ? 'outline' : 'primary'}
          busy={toggling}
          onConfirm={() => void toggle()}
        />

        <Pressable onPress={() => router.push('/billetera')} accessibilityRole="button" style={styles.cashRow}>
          <Text style={styles.cashText}>
            Efectivo en mano {formatMoney(driver.cash_on_hand)} de {formatMoney(driver.cash_limit)}
          </Text>
          <Text style={styles.cashLink}>Billetera ›</Text>
        </Pressable>
      </View>

      <DriverDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </View>
  );
}

function RoundButton({ a11y, onPress, children }: { a11y: string; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => [styles.round, pressed && { opacity: 0.8 }]}
    >
      {children}
    </Pressable>
  );
}

const shadow = { boxShadow: '0 4px 14px rgba(5, 46, 22, 0.22)' } as const;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.mintStrong },

  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Los toques fuera de los botones pasan al mapa.
    pointerEvents: 'box-none',
  },
  round: { width: 48, height: 48, borderRadius: 24, backgroundColor: theme.card, alignItems: 'center', justifyContent: 'center', ...shadow },
  burger: { gap: 4 },
  burgerLine: { width: 20, height: 2.5, borderRadius: 2, backgroundColor: theme.primaryDark },
  locate: { width: 22, height: 22, borderRadius: 11, borderWidth: 2.5, borderColor: theme.primary, alignItems: 'center', justifyContent: 'center' },
  locateDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.primary },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, paddingHorizontal: 16, height: 40, ...shadow },
  pillOn: { backgroundColor: theme.primary },
  pillOff: { backgroundColor: theme.primaryDark },
  pillDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.muted },
  pillDotOn: { backgroundColor: theme.brandAccent },
  pillText: { fontSize: 15, fontWeight: '800', color: theme.onPrimaryDarkMuted },
  pillTextOn: { color: theme.primaryText },

  noGps: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  noGpsText: { fontSize: 13, fontWeight: '700', color: theme.primaryDark },

  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.card,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
    boxShadow: '0 -6px 24px rgba(5, 46, 22, 0.18)',
  },
  handle: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: theme.border },
  title: { fontSize: 24, fontWeight: '900', color: theme.primaryDark },
  subtitle: { fontSize: 14, color: theme.muted, marginTop: -6 },

  notice: { borderRadius: 12, padding: 10, gap: 4 },
  noticeError: { backgroundColor: theme.dangerBg },
  noticeErrorText: { color: theme.danger, fontSize: 14, fontWeight: '600' },
  noticeLink: { color: theme.danger, fontSize: 14, fontWeight: '800', textDecorationLine: 'underline' },
  noticeWarn: { backgroundColor: theme.warnBg },
  noticeWarnText: { color: theme.warn, fontSize: 14, fontWeight: '600' },

  orderCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: theme.primaryDark, borderRadius: 18, padding: 14 },
  orderLabel: { fontSize: 11, fontWeight: '900', letterSpacing: 1, color: theme.brandAccent },
  orderTitle: { fontSize: 17, fontWeight: '900', color: theme.primaryText },
  orderMeta: { fontSize: 13, color: theme.onPrimaryDarkMuted },
  orderGo: { fontSize: 15, fontWeight: '900', color: theme.primaryText },

  availableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: theme.mint,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    minHeight: 52,
  },
  availableText: { flex: 1, fontSize: 15, fontWeight: '800', color: theme.primaryDark },
  count: { minWidth: 30, height: 30, borderRadius: 15, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  countText: { color: theme.primaryText, fontWeight: '900' },
  chevron: { fontSize: 22, color: theme.muted },

  cashRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cashText: { flex: 1, fontSize: 13, color: theme.muted },
  cashLink: { fontSize: 14, fontWeight: '800', color: theme.primary },
});
