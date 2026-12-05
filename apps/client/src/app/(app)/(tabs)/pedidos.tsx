import { formatDateTime, formatMoney, friendlyMessage, ORDER_STATUS_LABEL } from '@covery/mobile-core';
import {
  Badge,
  Loading,
  Muted,
  Notice,
  PressableCard,
  Screen,
  Subtitle,
  useRemoteData,
  useSession,
} from '@covery/mobile-core/react';
import { TERMINAL_ORDER_STATUSES, type OrderStatus } from '@covery/shared';
import { router } from 'expo-router';

interface OrderRow {
  id: string;
  merchant_id: string;
  status: OrderStatus;
  total_amount: number;
  created_at: string;
}

export default function Pedidos() {
  const { supabase } = useSession();
  const result = useRemoteData(
    async () => {
      // RLS: el cliente solo ve sus pedidos. No se pide el domicilio (no hace falta).
      const { data, error } = await supabase
        .from('orders')
        .select('id, merchant_id, status, total_amount, created_at')
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw error;
      const orders = data as OrderRow[];
      const ids = [...new Set(orders.map((o) => o.merchant_id))];
      const names = new Map<string, string>();
      if (ids.length > 0) {
        const merchants = await supabase.from('merchants_public').select('id, name').in('id', ids);
        if (merchants.error) throw merchants.error;
        for (const m of merchants.data as { id: string; name: string }[]) names.set(m.id, m.name);
      }
      return orders.map((o) => ({ ...o, merchantName: names.get(o.merchant_id) ?? 'Comercio' }));
    },
    { intervalMs: 15_000 },
  );

  if (result.loading) return <Loading />;
  if (!result.data) return <Screen><Notice tone="error">{friendlyMessage(result.error)}</Notice></Screen>;

  return (
    <Screen refreshing={false} onRefresh={result.reload}>
      {result.data.length === 0 ? <Muted>Todavía no hiciste pedidos.</Muted> : null}
      {result.data.map((o) => (
        <PressableCard key={o.id} onPress={() => router.push({ pathname: '/pedido/[id]', params: { id: o.id } })}>
          <Subtitle>{o.merchantName}</Subtitle>
          <Muted>
            {formatDateTime(o.created_at)} · {formatMoney(o.total_amount)}
          </Muted>
          <Badge
            label={ORDER_STATUS_LABEL[o.status]}
            tone={o.status === 'CANCELLED' ? 'error' : TERMINAL_ORDER_STATUSES.has(o.status) ? 'ok' : 'warn'}
          />
        </PressableCard>
      ))}
    </Screen>
  );
}
