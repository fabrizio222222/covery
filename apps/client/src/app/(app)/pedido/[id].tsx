import {
  formatDateTime,
  formatMoney,
  friendlyMessage,
  mapsUrl,
  ORDER_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  PAYMENT_STATUS_LABEL,
} from '@covery/mobile-core';
import {
  Badge,
  Body,
  Button,
  Card,
  Loading,
  Muted,
  Notice,
  Screen,
  Subtitle,
  Title,
  useRemoteData,
  useSession,
} from '@covery/mobile-core/react';
import {
  TERMINAL_ORDER_STATUSES,
  TRACKABLE_ORDER_STATUSES,
  uuid,
  type OrderStatus,
  type PaymentMethod,
  type PaymentStatus,
} from '@covery/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { openMercadoPagoCheckout } from '@/lib/payments';
import { theme } from '@/theme';

/** Estados en los que el cliente ve el código de entrega. */
const CODE_STATUSES = new Set<OrderStatus>(['ASSIGNED_TO_DRIVER', 'PICKED_UP']);

/** Pasos visibles del seguimiento (CANCELLED se muestra aparte). */
const STEPS: { status: OrderStatus[]; label: string }[] = [
  { status: ['CREATED'], label: 'Recibido' },
  { status: ['ACCEPTED_BY_MERCHANT', 'PREPARING'], label: 'Preparando' },
  { status: ['READY_FOR_PICKUP', 'ASSIGNED_TO_DRIVER'], label: 'Listo' },
  { status: ['PICKED_UP'], label: 'En camino' },
  { status: ['DELIVERED'], label: 'Entregado' },
];

interface OrderDetail {
  id: string;
  merchant_id: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  subtotal_amount: number;
  delivery_fee: number;
  total_amount: number;
  visual_reference: string;
  cancel_reason: string | null;
  created_at: string;
}

export default function Pedido() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = uuid.safeParse(rawId).success ? rawId : null;
  const { supabase } = useSession();
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState<'cancel' | 'pay' | null>(null);
  const [finished, setFinished] = useState(false);

  const result = useRemoteData(
    async () => {
      if (!id) return null;
      const { data, error } = await supabase
        .from('orders')
        .select(
          'id, merchant_id, status, payment_method, payment_status, subtotal_amount, delivery_fee, total_amount, visual_reference, cancel_reason, created_at',
        )
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const order = data as OrderDetail;

      const [items, merchant, driver, code] = await Promise.all([
        supabase.from('order_items').select('product_name, quantity, unit_price').eq('order_id', id).order('product_name'),
        supabase.from('merchants_public').select('name').eq('id', order.merchant_id).maybeSingle(),
        // La base solo devuelve la ubicación mientras el pedido está en camino.
        TRACKABLE_ORDER_STATUSES.has(order.status)
          ? supabase.rpc('get_order_driver_location', { p_order_id: id })
          : Promise.resolve({ data: null, error: null }),
        CODE_STATUSES.has(order.status)
          ? supabase.from('order_delivery_codes').select('code, verified_at').eq('order_id', id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (items.error) throw items.error;
      setFinished(TERMINAL_ORDER_STATUSES.has(order.status));
      return {
        order,
        items: items.data as { product_name: string; quantity: number; unit_price: number }[],
        merchantName: (merchant.data as { name: string } | null)?.name ?? 'Comercio',
        driver: ((driver.data as { lat: number; lng: number; updated_at: string }[] | null) ?? [])[0] ?? null,
        deliveryCode: (code.data as { code: string; verified_at: string | null } | null) ?? null,
      };
    },
    // Se actualiza cada 10 s hasta que el pedido termina.
    { key: id, intervalMs: finished ? undefined : 10_000 },
  );

  const reloadRef = useRef(result.reload);
  reloadRef.current = result.reload;
  useEffect(() => {
    if (!id || finished) return;
    const channel = supabase
      .channel(`order-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `id=eq.${id}` }, () => reloadRef.current())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_delivery_codes', filter: `order_id=eq.${id}` }, () =>
        reloadRef.current(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [id, finished, supabase]);

  if (result.loading) return <Loading />;
  if (result.error && !result.data) return <Screen><Notice tone="error">{friendlyMessage(result.error)}</Notice></Screen>;
  if (!result.data) return <Screen><Notice>No encontramos este pedido.</Notice></Screen>;

  const { order, items, merchantName, driver, deliveryCode } = result.data;
  const stepIndex = STEPS.findIndex((s) => s.status.includes(order.status));
  const awaitingPayment =
    order.payment_method === 'TRANSFER_MP' && order.payment_status === 'PENDING' && order.status === 'CREATED';

  function cancel() {
    Alert.alert('¿Cancelar el pedido?', 'Solo se puede mientras el comercio no lo aceptó.', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Sí, cancelar',
        style: 'destructive',
        onPress: async () => {
          setBusy('cancel');
          const { error } = await supabase.rpc('client_cancel_order', { p_order_id: order.id });
          setBusy(null);
          setMessage(error ? { tone: 'error', text: friendlyMessage(error) } : { tone: 'ok', text: 'Pedido cancelado.' });
          result.reload();
        },
      },
    ]);
  }

  async function pay() {
    setMessage(null);
    setBusy('pay');
    const error = await openMercadoPagoCheckout(order.id);
    setBusy(null);
    if (error) setMessage({ tone: 'error', text: error });
    result.reload();
  }

  return (
    <Screen refreshing={false} onRefresh={result.reload}>
      <Title>{merchantName}</Title>
      <Badge
        label={ORDER_STATUS_LABEL[order.status]}
        tone={order.status === 'CANCELLED' ? 'error' : order.status === 'DELIVERED' ? 'ok' : 'warn'}
      />
      <Muted>Pedido del {formatDateTime(order.created_at)}</Muted>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {order.status !== 'CANCELLED' ? (
        <View style={styles.steps} accessibilityLabel={`Estado: ${ORDER_STATUS_LABEL[order.status]}`}>
          {STEPS.map((s, i) => (
            <View key={s.label} style={styles.step}>
              <View style={[styles.stepBar, i <= stepIndex && styles.stepBarOn]} />
              <Text style={[styles.stepText, i === stepIndex && styles.stepTextOn]}>{s.label}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {deliveryCode ? (
        <View style={styles.codeCard} accessible accessibilityLabel={`Código de entrega: ${deliveryCode.code.split('').join(' ')}`}>
          <Text style={styles.codeLabel}>Código de entrega</Text>
          <View style={styles.codeDigits}>
            {deliveryCode.code.split('').map((d, i) => (
              <View key={i} style={styles.codeDigit}>
                <Text style={styles.codeDigitText}>{d}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.codeHelp}>
            {deliveryCode.verified_at
              ? '✓ El repartidor ya validó el código.'
              : 'Decíselo al repartidor solo cuando tengas el pedido en la mano.'}
          </Text>
        </View>
      ) : null}
      {order.status === 'CANCELLED' && order.cancel_reason ? <Notice>Motivo: {order.cancel_reason}</Notice> : null}

      {awaitingPayment ? (
        <Card>
          <Subtitle>Falta el pago</Subtitle>
          <Muted>
            El comercio empieza cuando Mercado Pago nos confirma el pago. Si ya pagaste, puede tardar unos segundos en
            actualizarse.
          </Muted>
          <Button label="Pagar con Mercado Pago" onPress={pay} loading={busy === 'pay'} />
        </Card>
      ) : null}

      {driver ? (
        <Card>
          <Subtitle>Tu repartidor</Subtitle>
          <Muted>Ubicación actualizada: {formatDateTime(driver.updated_at)}</Muted>
          <Button label="Ver en el mapa" variant="secondary" onPress={() => void Linking.openURL(mapsUrl(driver.lat, driver.lng))} />
        </Card>
      ) : null}

      <Card>
        <Subtitle>Detalle</Subtitle>
        {items.map((i) => (
          <Body key={i.product_name}>
            {i.quantity} × {i.product_name} · {formatMoney(Number(i.unit_price) * i.quantity)}
          </Body>
        ))}
        <Muted>Envío: {formatMoney(order.delivery_fee)}</Muted>
        <Subtitle>Total: {formatMoney(order.total_amount)}</Subtitle>
        <Muted>
          {PAYMENT_METHOD_LABEL[order.payment_method]} · {PAYMENT_STATUS_LABEL[order.payment_status]}
        </Muted>
        <Muted>Entrega: {order.visual_reference}</Muted>
      </Card>

      {order.status === 'CREATED' ? (
        <Button label="Cancelar pedido" variant="danger" onPress={cancel} loading={busy === 'cancel'} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  steps: { flexDirection: 'row', gap: 4 },
  step: { flex: 1, gap: 4 },
  stepBar: { height: 6, borderRadius: 3, backgroundColor: theme.mintStrong },
  stepBarOn: { backgroundColor: theme.primary },
  stepText: { fontSize: 11, color: theme.muted, textAlign: 'center' },
  stepTextOn: { color: theme.primaryDark, fontWeight: '800' },

  codeCard: { backgroundColor: theme.primaryDark, borderRadius: 18, padding: 16, gap: 10, alignItems: 'center' },
  codeLabel: { fontSize: 13, fontWeight: '800', color: theme.onPrimaryDarkMuted, textTransform: 'uppercase', letterSpacing: 1 },
  codeDigits: { flexDirection: 'row', gap: 10 },
  codeDigit: {
    width: 52,
    height: 62,
    borderRadius: 12,
    backgroundColor: theme.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeDigitText: { fontSize: 32, fontWeight: '900', color: theme.primaryDark },
  codeHelp: { fontSize: 13, color: theme.onPrimaryDarkMuted, textAlign: 'center' },
});
