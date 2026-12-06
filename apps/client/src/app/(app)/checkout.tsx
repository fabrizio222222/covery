import { cartItems, cartSubtotal, formatMoney, friendlyMessage } from '@covery/mobile-core';
import { Button, Notice, Screen } from '@covery/mobile-core/react';
import { createOrderInput, toCreateOrderRpcArgs } from '@covery/shared';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { OsmMap } from '@/components/osm-map';
import { useCart } from '@/lib/cart';
import { PAYMENT_CHOICES, addressTitle, composeReference, useCheckout } from '@/lib/checkout-state';
import { openMercadoPagoCheckout } from '@/lib/payments';
import { supabase } from '@/lib/supabase';
import { theme } from '@/theme';

interface Quote {
  subtotal: number;
  delivery_fee: number;
  total: number;
  is_interurban: boolean;
  distance_km: number;
}

export default function Checkout() {
  const { cart, dispatch } = useCart();
  const { address, payment } = useCheckout();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<'quoting' | 'ordering' | null>(null);
  // Un ID por intento de compra: si se reintenta (red caída), la base devuelve
  // el mismo pedido en vez de crear uno duplicado.
  const requestId = useRef(randomUUID());

  const method = payment ? PAYMENT_CHOICES[payment].method : null;
  const reference = address ? composeReference(address) : '';

  function parsedInput() {
    return createOrderInput.safeParse({
      merchantId: cart.merchantId,
      items: cartItems(cart),
      delivery: address ? { lat: address.lat, lng: address.lng } : undefined,
      visualReference: reference,
      paymentMethod: method ?? 'CASH',
      clientRequestId: requestId.current,
    });
  }

  // El desglose se recalcula solo cuando cambian la dirección o el carrito.
  const quoteKey = address && cart.merchantId ? `${address.lat},${address.lng}|${JSON.stringify(cartItems(cart))}` : null;
  useEffect(() => {
    setQuote(null);
    if (!quoteKey) return;
    void getQuote();
  }, [quoteKey]);

  async function getQuote() {
    setMessage(null);
    const parsed = parsedInput();
    if (!parsed.success) {
      setMessage('Revisá la dirección de entrega.');
      return;
    }
    const args = toCreateOrderRpcArgs(parsed.data);
    setBusy('quoting');
    const { data, error } = await supabase.rpc('quote_order', {
      p_merchant_id: args.p_merchant_id,
      p_items: args.p_items,
      p_delivery_lat: args.p_delivery_lat,
      p_delivery_lng: args.p_delivery_lng,
    });
    setBusy(null);
    if (error) return setMessage(friendlyMessage(error));
    const row = (data as Quote[] | null)?.[0];
    setQuote(row ? { ...row, subtotal: Number(row.subtotal), delivery_fee: Number(row.delivery_fee), total: Number(row.total) } : null);
  }

  async function confirm() {
    setMessage(null);
    const parsed = parsedInput();
    if (!parsed.success || !quote || !method) return;
    setBusy('ordering');
    const { data: orderId, error } = await supabase.rpc('create_order', toCreateOrderRpcArgs(parsed.data));
    if (error || typeof orderId !== 'string') {
      setBusy(null);
      return setMessage(friendlyMessage(error));
    }
    dispatch({ type: 'clear' });
    if (method === 'TRANSFER_MP') {
      // Si falla, el pedido igual existe: desde su detalle se puede reintentar el pago.
      await openMercadoPagoCheckout(orderId);
    }
    setBusy(null);
    router.replace({ pathname: '/pedido/[id]', params: { id: orderId } });
  }

  if (!cart.merchantId || cart.lines.length === 0) {
    return (
      <Screen>
        <Notice>Tu carrito está vacío.</Notice>
        <Button label="Ver comercios" onPress={() => router.replace('/')} />
      </Screen>
    );
  }

  return (
    <Screen>
      {/* Mapa arriba con el punto de entrega */}
      <Section title="Entrega" action={address ? 'Cambiar' : undefined} onAction={() => router.push('/direccion')}>
        {address ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="Ajustar el punto en el mapa" onPress={() => router.push('/direccion')}>
              <OsmMap center={{ lat: address.lat, lng: address.lng }} interactive={false} height={150} initialZoom={16} />
            </Pressable>
            <Text style={styles.strong}>{addressTitle(address)}</Text>
            <Text style={styles.muted}>{reference}</Text>
          </>
        ) : (
          <>
            <Text style={styles.muted}>Marcá en el mapa dónde entregamos y completá los datos de la dirección.</Text>
            <Button label="📍 Agregar dirección" onPress={() => router.push('/direccion')} />
          </>
        )}
      </Section>

      <Section title={`Tu pedido · ${cart.merchantName ?? ''}`}>
        {cart.lines.map((l) => (
          <View key={l.productId} style={styles.line}>
            <Text style={styles.lineQty}>{l.quantity}×</Text>
            <Text style={styles.lineName}>{l.name}</Text>
            <Text style={styles.lineAmount}>{formatMoney(l.price * l.quantity)}</Text>
          </View>
        ))}
      </Section>

      <Section title="Método de pago" action={payment ? 'Cambiar' : undefined} onAction={() => router.push('/pago')}>
        {payment ? (
          <>
            <Text style={styles.strong}>{PAYMENT_CHOICES[payment].label}</Text>
            <Text style={styles.muted}>{PAYMENT_CHOICES[payment].detail}</Text>
            {method === 'TRANSFER_MP' ? (
              <Text style={styles.muted}>El comercio empieza a preparar cuando Mercado Pago confirma el pago.</Text>
            ) : null}
          </>
        ) : (
          <Button label="Elegir método de pago" variant="secondary" onPress={() => router.push('/pago')} />
        )}
      </Section>

      {message ? <Notice tone="error">{message}</Notice> : null}

      {/* Desglose de costos */}
      <Section title="Resumen">
        {busy === 'quoting' ? (
          <ActivityIndicator color={theme.primary} />
        ) : quote ? (
          <>
            <Row label="Productos" value={formatMoney(quote.subtotal)} />
            <Row
              label={`Envío${quote.is_interurban ? ' entre localidades' : ''} (${quote.distance_km} km)`}
              value={formatMoney(quote.delivery_fee)}
            />
            <View style={styles.divider} />
            <Row label="Total" value={formatMoney(quote.total)} total />
          </>
        ) : (
          <>
            <Row label="Productos (estimado)" value={formatMoney(cartSubtotal(cart))} />
            <Text style={styles.muted}>
              {address ? 'No pudimos calcular el envío.' : 'El envío se calcula cuando elijas la dirección.'}
            </Text>
            {address ? <Button label="Calcular de nuevo" variant="secondary" onPress={getQuote} /> : null}
          </>
        )}
      </Section>

      <Button
        label={!address ? 'Falta la dirección' : !method ? 'Elegí cómo pagar' : quote ? `Confirmar pedido · ${formatMoney(quote.total)}` : 'Calculando total…'}
        onPress={confirm}
        disabled={!quote || !method}
        loading={busy === 'ordering'}
      />
    </Screen>
  );
}

function Section({
  title,
  action,
  onAction,
  children,
}: {
  title: string;
  action?: string | undefined;
  onAction?: () => void;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {action && onAction ? (
          <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}>
            <Text style={styles.sectionAction}>{action}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Row({ label, value, total }: { label: string; value: string; total?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, total && styles.rowTotal]}>{label}</Text>
      <Text style={[styles.rowValue, total && styles.rowTotal]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    backgroundColor: theme.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 14,
    gap: 8,
  },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: theme.accent, textTransform: 'uppercase', letterSpacing: 0.5, flexShrink: 1 },
  sectionAction: { fontSize: 14, fontWeight: '700', color: theme.primary },
  strong: { fontSize: 16, fontWeight: '700', color: theme.text },
  muted: { fontSize: 13, color: theme.muted },
  line: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  lineQty: { fontSize: 15, fontWeight: '800', color: theme.primary, minWidth: 30 },
  lineName: { flex: 1, fontSize: 15, color: theme.text },
  lineAmount: { fontSize: 15, color: theme.text },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowLabel: { fontSize: 15, color: theme.text, flexShrink: 1 },
  rowValue: { fontSize: 15, color: theme.text },
  rowTotal: { fontSize: 18, fontWeight: '800', color: theme.primaryDark },
  divider: { height: 1, backgroundColor: theme.border },
});
