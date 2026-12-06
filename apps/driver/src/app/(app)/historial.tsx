import { formatDateTime, formatMoney, friendlyMessage, ORDER_STATUS_LABEL } from '@covery/mobile-core';
import { Badge, Button, Card, Loading, Muted, Notice, Screen, Subtitle, useRemoteData, useSession } from '@covery/mobile-core/react';
import type { OrderStatus } from '@covery/shared';
import { router } from 'expo-router';

interface HistoryRow {
  id: string;
  merchant_id: string;
  status: OrderStatus;
  delivery_fee: number;
  total_amount: number;
  delivered_at: string | null;
  created_at: string;
}

export default function Historial() {
  const { supabase } = useSession();
  // Vista sin domicilios: el historial no guarda dónde vive cada cliente.
  const result = useRemoteData(async () => {
    const { data, error } = await supabase
      .from('driver_order_history')
      .select('id, merchant_id, status, delivery_fee, total_amount, delivered_at, created_at')
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    const rows = data as HistoryRow[];
    const ids = [...new Set(rows.map((r) => r.merchant_id))];
    const names = new Map<string, string>();
    if (ids.length > 0) {
      const merchants = await supabase.from('merchants_public').select('id, name').in('id', ids);
      if (merchants.error) throw merchants.error;
      for (const m of merchants.data as { id: string; name: string }[]) names.set(m.id, m.name);
    }
    return rows.map((r) => ({ ...r, merchantName: names.get(r.merchant_id) ?? 'Comercio' }));
  });

  if (result.loading) return <Loading />;
  if (!result.data) return <Screen><Notice tone="error">{friendlyMessage(result.error)}</Notice></Screen>;

  return (
    <Screen refreshing={false} onRefresh={result.reload}>
      <Button label="Ver billetera: acumulado del mes y por día" variant="secondary" onPress={() => router.push('/billetera')} />
      {result.data.length === 0 ? <Muted>Todavía no hiciste entregas.</Muted> : null}
      {result.data.map((r) => (
        <Card key={r.id}>
          <Subtitle>{r.merchantName}</Subtitle>
          <Muted>
            {formatDateTime(r.delivered_at ?? r.created_at)} · envío {formatMoney(r.delivery_fee)}
          </Muted>
          <Badge label={ORDER_STATUS_LABEL[r.status]} tone={r.status === 'DELIVERED' ? 'ok' : 'info'} />
        </Card>
      ))}
    </Screen>
  );
}
