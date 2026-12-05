import { cartItems, cartSubtotal, formatMoney, friendlyMessage } from '@covery/mobile-core';
import {
  Body,
  Button,
  Card,
  Choice,
  Field,
  Muted,
  Notice,
  Screen,
  Subtitle,
  useSession,
} from '@covery/mobile-core/react';
import { createOrderInput, toCreateOrderRpcArgs, type PaymentMethod } from '@covery/shared';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking } from 'react-native';
import { useCart } from '@/lib/cart';
import { openMercadoPagoCheckout } from '@/lib/payments';

interface Quote {
  subtotal: number;
  delivery_fee: number;
  total: number;
  is_interurban: boolean;
  distance_km: number;
}

const PAYMENT_OPTIONS = [
  { value: 'CASH', label: 'Efectivo' },
  { value: 'TRANSFER_MP', label: 'Mercado Pago' },
] as const;

export default function Checkout() {
  const { supabase } = useSession();
  const { cart, dispatch } = useCart();
  const [position, setPosition] = useState<{ lat: number; lng: number; accuracy: number | null } | null>(null);
  const [reference, setReference] = useState('');
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'warn'; text: string; settings?: boolean } | null>(null);
  const [busy, setBusy] = useState<'locating' | 'quoting' | 'ordering' | null>(null);
  // Un ID por intento de compra: si se reintenta (red caída), la base devuelve
  // el mismo pedido en vez de crear uno duplicado.
  const requestId = useRef(randomUUID());

  if (!cart.merchantId || cart.lines.length === 0) {
    return (
      <Screen>
        <Notice>Tu carrito está vacío.</Notice>
        <Button label="Ver comercios" onPress={() => router.replace('/')} />
      </Screen>
    );
  }

  function parsedInput() {
    return createOrderInput.safeParse({
      merchantId: cart.merchantId,
      items: cartItems(cart),
      delivery: position ? { lat: position.lat, lng: position.lng } : undefined,
      visualReference: reference,
      paymentMethod: method ?? 'CASH',
      clientRequestId: requestId.current,
    });
  }

  async function locate() {
    setMessage(null);
    setBusy('locating');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setMessage({
          tone: 'error',
          text: 'Necesitamos tu ubicación para calcular el envío y que el repartidor te encuentre.',
          settings: !permission.canAskAgain,
        });
        return;
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        setMessage({ tone: 'error', text: 'Activá la ubicación del teléfono y probá de nuevo.' });
        return;
      }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPosition({ lat: fix.coords.latitude, lng: fix.coords.longitude, accuracy: fix.coords.accuracy });
      setQuote(null);
    } catch {
      setMessage({ tone: 'error', text: 'No pudimos obtener tu ubicación. Probá de nuevo al aire libre.' });
    } finally {
      setBusy(null);
    }
  }

  async function getQuote() {
    setMessage(null);
    const parsed = parsedInput();
    if (!parsed.success) {
      const missing = parsed.error.issues.map((i) => String(i.path[0]));
      setMessage({
        tone: 'error',
        text: missing.includes('delivery')
          ? 'Primero tomá tu ubicación.'
          : missing.includes('visualReference')
            ? 'Escribí una referencia para encontrarte (3 a 300 caracteres).'
            : 'Revisá los datos del pedido.',
      });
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
    if (error) return setMessage({ tone: 'error', text: friendlyMessage(error) });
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
      return setMessage({ tone: 'error', text: friendlyMessage(error) });
    }
    dispatch({ type: 'clear' });
    if (method === 'TRANSFER_MP') {
      // Si falla, el pedido igual existe: desde su detalle se puede reintentar el pago.
      await openMercadoPagoCheckout(orderId);
    }
    setBusy(null);
    router.replace({ pathname: '/pedido/[id]', params: { id: orderId } });
  }

  return (
    <Screen>
      <Card>
        <Subtitle>{cart.merchantName}</Subtitle>
        {cart.lines.map((l) => (
          <Body key={l.productId}>
            {l.quantity} × {l.name}
          </Body>
        ))}
        <Muted>Subtotal estimado: {formatMoney(cartSubtotal(cart))}</Muted>
      </Card>

      <Card>
        <Subtitle>¿Dónde entregamos?</Subtitle>
        {position ? (
          <Muted>
            Ubicación tomada{position.accuracy ? ` (precisión ±${Math.round(position.accuracy)} m)` : ''}.
          </Muted>
        ) : (
          <Muted>Usamos el GPS del teléfono. Hacelo desde el lugar de entrega.</Muted>
        )}
        {position?.accuracy && position.accuracy > 100 ? (
          <Notice tone="warn">La ubicación es aproximada. Sumá una referencia bien clara.</Notice>
        ) : null}
        <Button
          label={position ? 'Volver a tomar mi ubicación' : 'Usar mi ubicación actual'}
          variant={position ? 'secondary' : 'primary'}
          onPress={locate}
          loading={busy === 'locating'}
        />
        <Field
          label="Referencia"
          placeholder="Ej.: casa azul con portón verde, al lado del almacén"
          value={reference}
          onChangeText={(t) => {
            setReference(t);
            setQuote(null);
          }}
          maxLength={300}
          multiline
        />
      </Card>

      <Card>
        <Subtitle>Pago</Subtitle>
        <Choice options={PAYMENT_OPTIONS} value={method} onChange={setMethod} />
        {method === 'TRANSFER_MP' ? (
          <Muted>Vas a pagar en Mercado Pago. El comercio empieza a preparar cuando se confirma el pago.</Muted>
        ) : null}
      </Card>

      {message ? (
        <Notice tone={message.tone}>
          {message.text}
          {message.settings ? ' Podés habilitarla en Ajustes.' : ''}
        </Notice>
      ) : null}
      {message?.settings ? <Button label="Abrir Ajustes" variant="secondary" onPress={() => void Linking.openSettings()} /> : null}

      {quote ? (
        <Card>
          <Body>Productos: {formatMoney(quote.subtotal)}</Body>
          <Body>
            Envío{quote.is_interurban ? ' entre localidades' : ''} ({quote.distance_km} km): {formatMoney(quote.delivery_fee)}
          </Body>
          <Subtitle>Total: {formatMoney(quote.total)}</Subtitle>
          <Button
            label={method ? 'Confirmar pedido' : 'Elegí cómo pagar'}
            onPress={confirm}
            disabled={!method}
            loading={busy === 'ordering'}
          />
        </Card>
      ) : (
        <Button label="Calcular total" onPress={getQuote} loading={busy === 'quoting'} />
      )}
    </Screen>
  );
}
