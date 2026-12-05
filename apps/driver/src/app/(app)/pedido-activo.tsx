import { formatMoney, friendlyMessage, mapsUrl, ORDER_STATUS_LABEL } from '@covery/mobile-core';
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
import type { OrderStatus, PaymentMethod, PaymentStatus } from '@covery/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking } from 'react-native';
import { useDriver } from '@/lib/driver';

interface ActiveOrder {
  order_id: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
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

export default function PedidoActivo() {
  const { supabase } = useSession();
  const { reload: reloadDriver } = useDriver();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  if (result.loading) return <Loading />;
  if (result.error && result.data === undefined) {
    return <Screen><Notice tone="error">{friendlyMessage(result.error)}</Notice></Screen>;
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

  function advance() {
    if (!order) return;
    const title = pickedUp ? '¿Entregaste el pedido?' : '¿Retiraste el pedido?';
    const detail = pickedUp
      ? isCash
        ? `Confirmá que cobraste ${formatMoney(order.total_amount)} en efectivo.`
        : 'Ya está pagado con Mercado Pago: no cobres nada.'
      : 'Confirmá que tenés todos los productos.';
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
      <Title>{order.merchant_name}</Title>
      <Badge label={ORDER_STATUS_LABEL[order.status]} tone="warn" />
      {message ? <Notice tone="error">{message}</Notice> : null}

      <Card>
        <Subtitle>1. Retirar</Subtitle>
        <Body>{order.merchant_reference}</Body>
        {order.items.map((i) => (
          <Muted key={i.name}>
            {i.quantity} × {i.name}
          </Muted>
        ))}
        <Button
          label="Cómo llegar al comercio"
          variant="secondary"
          onPress={() => void Linking.openURL(mapsUrl(order.merchant_lat, order.merchant_lng))}
        />
      </Card>

      <Card>
        <Subtitle>2. Entregar</Subtitle>
        <Body>{order.client_name}</Body>
        <Body>{order.delivery_reference}</Body>
        <Button
          label="Cómo llegar al cliente"
          variant="secondary"
          onPress={() => void Linking.openURL(mapsUrl(order.delivery_lat, order.delivery_lng))}
        />
        {order.client_phone ? (
          <Button label="Llamar al cliente" variant="secondary" onPress={() => void Linking.openURL(`tel:${order.client_phone}`)} />
        ) : (
          <Muted>El cliente no cargó teléfono.</Muted>
        )}
      </Card>

      <Card>
        <Subtitle>Cobro</Subtitle>
        {isCash ? (
          <Body>Cobrás en efectivo: {formatMoney(order.total_amount)}</Body>
        ) : (
          <Body>Pagado con Mercado Pago. No cobres nada.</Body>
        )}
      </Card>

      <Button label={pickedUp ? 'Marcar como entregado' : 'Marcar como retirado'} onPress={advance} loading={busy} />
    </Screen>
  );
}
