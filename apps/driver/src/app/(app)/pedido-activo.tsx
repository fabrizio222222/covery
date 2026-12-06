import { distanceMeters, formatMoney, friendlyMessage, mapsUrl, parseDeliveryReference } from '@covery/mobile-core';
import { Body, Button, Card, Field, Loading, Muted, Notice, Screen, Subtitle, useRemoteData, useSession } from '@covery/mobile-core/react';
import type { OrderStatus, PaymentMethod, PaymentStatus } from '@covery/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { agoText, useNow } from '@/components/location-card';
import { LiveMap, type MapMarker } from '@/components/live-map';
import { useDriver } from '@/lib/driver';
import { theme } from '@/theme';

interface ActiveOrder {
  order_id: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  subtotal_amount: number;
  delivery_fee: number;
  total_amount: number;
  merchant_name: string;
  merchant_lat: number;
  merchant_lng: number;
  merchant_reference: string;
  delivery_lat: number;
  delivery_lng: number;
  delivery_reference: string;
  client_name: string;
  client_phone: string | null;
  items: { name: string; quantity: number }[];
}

/**
 * Etapas del reparto, sobre los estados reales del pedido (los mismos que ve
 * el cliente en su seguimiento en tiempo real):
 *   ASSIGNED_TO_DRIVER → en camino al comercio
 *   PICKED_UP          → retirado, en camino al cliente
 *   DELIVERED          → entregado (exige el código de 4 dígitos validado)
 */
const STAGES = ['En camino al comercio', 'Retirado', 'En camino al cliente', 'Entregado'] as const;

function stageIndex(status: OrderStatus): number {
  if (status === 'PICKED_UP') return 2;
  if (status === 'DELIVERED') return 3;
  return 0;
}

export default function PedidoActivo() {
  const { supabase } = useSession();
  const { reload: reloadDriver, position, online, refreshPosition } = useDriver();
  const now = useNow();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Código de 4 dígitos que el cliente ve en su app: sin validarlo, la base
  // no deja marcar el pedido como entregado.
  const [code, setCode] = useState('');
  const [codeResult, setCodeResult] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [codeVerified, setCodeVerified] = useState(false);

  // Domicilio y teléfono del cliente: la base los entrega solo mientras el
  // pedido está asignado a este repartidor y en curso.
  const result = useRemoteData(
    async () => {
      const { data, error } = await supabase.rpc('driver_get_active_order');
      if (error) throw error;
      return ((data as ActiveOrder[] | null) ?? [])[0] ?? null;
    },
    { intervalMs: 15_000 },
  );

  // Para el mapa: si todavía no hay lectura del GPS, pedir una puntual.
  useEffect(() => {
    if (!position) void refreshPosition();
    // Solo al abrir la pantalla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (result.loading) return <Loading />;
  if (result.error && result.data === undefined) {
    return (
      <Screen>
        <Notice tone="error">{friendlyMessage(result.error)}</Notice>
      </Screen>
    );
  }
  const order = result.data;
  if (!order) {
    return (
      <Screen>
        <Notice>No tenés un pedido en curso.</Notice>
        <Button label="Volver" onPress={() => router.back()} />
      </Screen>
    );
  }

  const isCash = order.payment_method === 'CASH';
  const pickedUp = order.status === 'PICKED_UP';
  const stage = stageIndex(order.status);
  const address = parseDeliveryReference(order.delivery_reference);

  // Mapa: repartidor (en vivo), comercio y cliente. La línea va hacia el
  // próximo destino: el comercio antes de retirar, el cliente después.
  const merchantPoint = { lat: order.merchant_lat, lng: order.merchant_lng };
  const clientPoint = { lat: order.delivery_lat, lng: order.delivery_lng };
  const target = pickedUp ? clientPoint : merchantPoint;
  const mapMarkers: MapMarker[] = [
    ...(pickedUp ? [] : [{ id: 'merchant', kind: 'merchant' as const, point: merchantPoint, label: order.merchant_name }]),
    { id: 'client', kind: 'client', point: clientPoint, label: 'Entrega' },
    ...(position ? [{ id: 'driver', kind: 'driver' as const, point: position, label: 'Vos' }] : []),
  ];
  const routeFrom = position ?? (pickedUp ? merchantPoint : null);
  const meters = routeFrom ? distanceMeters(routeFrom, target) : null;
  const distanceText = meters === null ? null : meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1)} km`;

  async function verifyCode() {
    if (!order) return;
    setCodeResult(null);
    if (!/^[0-9]{4}$/.test(code)) {
      setCodeResult({ tone: 'error', text: 'El código tiene 4 números.' });
      return;
    }
    setVerifying(true);
    const { data, error } = await supabase.rpc('driver_verify_delivery_code', { p_order_id: order.order_id, p_code: code });
    setVerifying(false);
    if (error) return setCodeResult({ tone: 'error', text: friendlyMessage(error) });
    if (data === true) {
      setCodeVerified(true);
      setCodeResult({ tone: 'ok', text: 'Código correcto. Ya podés marcar el pedido como entregado.' });
    } else {
      setCodeResult({ tone: 'error', text: 'Código incorrecto. Pedile al cliente que lo revise en su app.' });
    }
  }

  function advance() {
    if (!order) return;
    const title = pickedUp ? '¿Entregaste el pedido?' : '¿Retiraste el pedido?';
    const detail = pickedUp
      ? isCash
        ? `Confirmá que cobraste ${formatMoney(order.total_amount)} en efectivo.`
        : 'Ya está pagado con Mercado Pago: no cobres nada.'
      : 'Confirmá que tenés todos los productos. El cliente va a ver que vas en camino.';
    Alert.alert(title, detail, [
      { text: 'Todavía no', style: 'cancel' },
      {
        text: 'Sí, confirmar',
        onPress: async () => {
          setMessage(null);
          setBusy(true);
          const { error } = await supabase.rpc(pickedUp ? 'driver_mark_delivered' : 'driver_mark_picked_up', {
            p_order_id: order.order_id,
          });
          setBusy(false);
          if (error) return setMessage(friendlyMessage(error));
          if (pickedUp) {
            reloadDriver();
            router.back();
          } else {
            result.reload();
          }
        },
      },
    ]);
  }

  return (
    <Screen refreshing={false} onRefresh={result.reload}>
      {/* Etapas del reparto: lo mismo que ve el cliente en su seguimiento. */}
      <View style={styles.hero}>
        <Text style={styles.heroLabel}>Entrega en curso</Text>
        <Text style={styles.heroTitle}>{STAGES[stage]}</Text>
        <View style={styles.stages} accessibilityRole="progressbar" accessibilityLabel={`Etapa ${stage + 1} de 4: ${STAGES[stage]}`}>
          {STAGES.map((s, i) => (
            <View key={s} style={styles.stage}>
              <View style={[styles.stageBar, i <= stage && styles.stageBarDone]} />
              <Text style={[styles.stageText, i <= stage && styles.stageTextDone]} numberOfLines={2}>
                {s}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {message ? <Notice tone="error">{message}</Notice> : null}

      {/* Mapa en vivo del recorrido */}
      <Card>
        <View style={styles.mapHead}>
          <Subtitle>{pickedUp ? 'Hacia el cliente' : 'Hacia el comercio'}</Subtitle>
          {distanceText ? <Text style={styles.distance}>{position ? `a ${distanceText}` : `${distanceText} en línea recta`}</Text> : null}
        </View>
        <LiveMap markers={mapMarkers} route={routeFrom ? [routeFrom, target] : null} height={300} />
        <Muted>
          {position
            ? `Tu posición: ${agoText(position.at, now)}${online ? '' : ' · estás desconectado: el cliente no ve tu ubicación'}.`
            : 'Esperando tu ubicación… Revisá que el GPS esté activo.'}{' '}
          C = comercio · E = entrega. La línea es en línea recta: para el recorrido usá «Cómo llegar».
        </Muted>
      </Card>

      {/* 1. Comercio */}
      <Card>
        <Text style={[styles.step, !pickedUp && styles.stepActive]}>1 · RETIRAR</Text>
        <Subtitle>{order.merchant_name}</Subtitle>
        {order.merchant_reference ? <Body>{order.merchant_reference}</Body> : null}
        <View style={styles.items}>
          {order.items.map((i) => (
            <Text key={i.name} style={styles.item}>
              <Text style={styles.qty}>{i.quantity} ×</Text> {i.name}
            </Text>
          ))}
        </View>
        <Button
          label="Cómo llegar al comercio"
          variant={pickedUp ? 'secondary' : 'primary'}
          onPress={() => void Linking.openURL(mapsUrl(order.merchant_lat, order.merchant_lng))}
        />
      </Card>

      {/* 2. Cliente y dirección completa */}
      <Card>
        <Text style={[styles.step, pickedUp && styles.stepActive]}>2 · ENTREGAR</Text>
        <Subtitle>{order.client_name}</Subtitle>
        {address.structured ? (
          <View style={styles.address}>
            <AddressRow label="Dirección" value={address.street} strong />
            <AddressRow label="Barrio" value={address.neighborhood} />
            <AddressRow label="Tipo" value={address.type} />
            <AddressRow label="Edificio" value={address.building} />
            <AddressRow label="Depto / piso" value={address.unit} />
            <AddressRow label="Código de acceso" value={address.accessCode} strong />
            {address.notes ? (
              <View style={styles.notes}>
                <Text style={styles.notesLabel}>Notas del cliente</Text>
                <Text style={styles.notesText}>{address.notes}</Text>
              </View>
            ) : null}
          </View>
        ) : (
          <Body>{address.raw || 'Sin referencia. Guiate por el punto del mapa.'}</Body>
        )}
        <Button
          label="Cómo llegar al cliente"
          variant={pickedUp ? 'primary' : 'secondary'}
          onPress={() => void Linking.openURL(mapsUrl(order.delivery_lat, order.delivery_lng))}
        />
        {order.client_phone ? (
          <Button label="Llamar al cliente" variant="secondary" onPress={() => void Linking.openURL(`tel:${order.client_phone}`)} />
        ) : (
          <Muted>El cliente no cargó teléfono.</Muted>
        )}
      </Card>

      {/* 3. Código de entrega (obligatorio) */}
      {pickedUp ? (
        <Card>
          <Text style={[styles.step, styles.stepActive]}>3 · CÓDIGO DE ENTREGA</Text>
          <Muted>Pedile al cliente el código de 4 números que ve en su app. Sin validarlo no se puede cerrar la entrega.</Muted>
          <Field
            label="Código"
            value={code}
            onChangeText={(t) => {
              setCode(t.replace(/[^0-9]/g, '').slice(0, 4));
              setCodeResult(null);
            }}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="0000"
            editable={!codeVerified}
          />
          {codeResult ? <Notice tone={codeResult.tone}>{codeResult.text}</Notice> : null}
          {codeVerified ? null : <Button label="Validar código" onPress={verifyCode} loading={verifying} disabled={code.length !== 4} />}
        </Card>
      ) : null}

      {/* Cobro */}
      <Card>
        <Subtitle>Cobro</Subtitle>
        <View style={styles.money}>
          <MoneyRow label="Productos" value={formatMoney(order.subtotal_amount)} />
          <MoneyRow label="Envío" value={formatMoney(order.delivery_fee)} />
          <MoneyRow label="Total" value={formatMoney(order.total_amount)} strong />
        </View>
        {isCash ? (
          <Notice tone="warn">Cobrás en efectivo: {formatMoney(order.total_amount)}</Notice>
        ) : (
          <Notice tone="ok">Pagado con Mercado Pago. No cobres nada.</Notice>
        )}
      </Card>

      {pickedUp ? (
        <Button label="Marcar como entregado" onPress={advance} loading={busy} disabled={!codeVerified} />
      ) : (
        <Button label="Ya retiré el pedido · voy al cliente" onPress={advance} loading={busy} />
      )}
      {pickedUp && !codeVerified ? <Muted>Validá el código para habilitar la entrega.</Muted> : null}
    </Screen>
  );
}

function AddressRow({ label, value, strong }: { label: string; value: string | null; strong?: boolean }) {
  if (!value) return null;
  return (
    <View style={styles.addrRow}>
      <Text style={styles.addrLabel}>{label}</Text>
      <Text style={[styles.addrValue, strong && styles.addrStrong]}>{value}</Text>
    </View>
  );
}

function MoneyRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.moneyRow}>
      <Text style={[styles.moneyLabel, strong && styles.moneyStrong]}>{label}</Text>
      <Text style={[styles.moneyValue, strong && styles.moneyStrong]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mapHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  distance: { fontSize: 15, fontWeight: '900', color: theme.primary },
  hero: { backgroundColor: theme.primaryDark, borderRadius: 20, padding: 18, gap: 6 },
  heroLabel: { color: theme.onPrimaryDarkMuted, fontSize: 13, fontWeight: '700', letterSpacing: 0.5 },
  heroTitle: { color: theme.primaryText, fontSize: 24, fontWeight: '900' },
  stages: { flexDirection: 'row', gap: 6, marginTop: 8 },
  stage: { flex: 1, gap: 6 },
  stageBar: { height: 6, borderRadius: 3, backgroundColor: theme.accent },
  stageBarDone: { backgroundColor: theme.brandAccent },
  stageText: { color: theme.onPrimaryDarkMuted, fontSize: 11, fontWeight: '600', opacity: 0.75 },
  stageTextDone: { color: theme.primaryText, opacity: 1, fontWeight: '800' },

  step: { fontSize: 12, fontWeight: '800', letterSpacing: 1, color: theme.muted },
  stepActive: { color: theme.primary },

  items: { backgroundColor: theme.mint, borderRadius: 12, padding: 12, gap: 4 },
  item: { fontSize: 15, color: theme.text },
  qty: { fontWeight: '800', color: theme.primary },

  address: { gap: 8 },
  addrRow: { flexDirection: 'row', gap: 12, borderBottomWidth: 1, borderBottomColor: theme.border, paddingBottom: 6 },
  addrLabel: { width: 118, fontSize: 13, color: theme.muted, fontWeight: '600' },
  addrValue: { flex: 1, fontSize: 15, color: theme.text },
  addrStrong: { fontWeight: '800', color: theme.primaryDark },
  notes: { backgroundColor: theme.warnBg, borderRadius: 12, padding: 12, gap: 2 },
  notesLabel: { fontSize: 12, fontWeight: '800', color: theme.warn },
  notesText: { fontSize: 15, color: theme.text },

  money: { gap: 4 },
  moneyRow: { flexDirection: 'row', justifyContent: 'space-between' },
  moneyLabel: { fontSize: 15, color: theme.muted },
  moneyValue: { fontSize: 15, color: theme.text },
  moneyStrong: { fontSize: 17, fontWeight: '800', color: theme.primaryDark },
});
