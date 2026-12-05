import { formatMoney, friendlyMessage, PAYMENT_METHOD_LABEL } from '@covery/mobile-core';
import {
  Body,
  Button,
  Card,
  Loading,
  Muted,
  Notice,
  Screen,
  Subtitle,
  useRemoteData,
  useSession,
} from '@covery/mobile-core/react';
import type { PaymentMethod } from '@covery/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { useDriver } from '@/lib/driver';

interface AvailableOrder {
  order_id: string;
  merchant_name: string;
  destination_zone_code: string;
  is_interurban: boolean;
  distance_km: number;
  delivery_fee: number;
  total_amount: number;
  payment_method: PaymentMethod;
}

export default function Disponibles() {
  const { supabase } = useSession();
  const { online, reload: reloadDriver } = useDriver();
  const [message, setMessage] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);

  // La base no muestra domicilio ni datos del cliente hasta que el pedido se toma.
  const list = useRemoteData(
    async () => {
      const { data, error } = await supabase.rpc('driver_list_available_orders');
      if (error) throw error;
      return (data ?? []) as AvailableOrder[];
    },
    { enabled: online, intervalMs: 15_000 },
  );

  async function claim(orderId: string) {
    setMessage(null);
    setClaiming(orderId);
    const { error } = await supabase.rpc('driver_claim_order', { p_order_id: orderId });
    setClaiming(null);
    if (error) {
      setMessage(friendlyMessage(error));
      list.reload();
      return;
    }
    reloadDriver();
    router.push('/pedido-activo');
  }

  if (!online) {
    return (
      <Screen>
        <Notice>Conectate desde Inicio para ver pedidos disponibles.</Notice>
      </Screen>
    );
  }
  if (list.loading) return <Loading />;

  return (
    <Screen refreshing={false} onRefresh={list.reload}>
      {message ? <Notice tone="error">{message}</Notice> : null}
      {list.error ? <Notice tone="error">{friendlyMessage(list.error)}</Notice> : null}
      {list.data?.length === 0 ? <Muted>No hay pedidos listos en tu zona. Se actualiza solo.</Muted> : null}
      {list.data?.map((o) => (
        <Card key={o.order_id}>
          <Subtitle>{o.merchant_name}</Subtitle>
          <Body>
            Envío {formatMoney(o.delivery_fee)} · {o.distance_km} km{o.is_interurban ? ` · a ${o.destination_zone_code}` : ''}
          </Body>
          <Muted>
            {PAYMENT_METHOD_LABEL[o.payment_method]}
            {o.payment_method === 'CASH' ? ` · cobrás ${formatMoney(o.total_amount)}` : ' · ya pagado'}
          </Muted>
          <Button label="Tomar pedido" onPress={() => claim(o.order_id)} loading={claiming === o.order_id} disabled={claiming !== null} />
        </Card>
      ))}
    </Screen>
  );
}
