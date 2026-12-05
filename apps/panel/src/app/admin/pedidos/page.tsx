import { ActionForm } from '@/components/action-form';
import { formatDateTime, formatMoney, ORDER_STATUS_LABEL, PAYMENT_LABEL } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { cancelOrder } from '../actions';

interface Row {
  id: string;
  status: string;
  payment_method: string;
  payment_status: string;
  origin_zone_code: string;
  destination_zone_code: string;
  total_amount: number;
  delivery_fee: number;
  cancel_reason: string | null;
  created_at: string;
  merchant: { name: string } | null;
  client: { full_name: string } | null;
}

const TERMINAL = new Set(['DELIVERED', 'CANCELLED']);

export default async function AdminOrdersPage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('orders')
    .select(
      'id, status, payment_method, payment_status, origin_zone_code, destination_zone_code, total_amount, delivery_fee, cancel_reason, created_at, merchant:merchants(name), client:profiles!orders_client_id_fkey(full_name)',
    )
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];

  return (
    <>
      <h1>Pedidos</h1>
      <p className="muted">Últimos 100 pedidos.</p>
      <table>
        <thead>
          <tr>
            <th>Pedido</th>
            <th>Comercio / cliente</th>
            <th>Estado</th>
            <th>Total</th>
            <th>Acciones</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id}>
              <td>
                #{o.id.slice(0, 8)}
                <div className="muted">{formatDateTime(o.created_at)}</div>
              </td>
              <td>
                {o.merchant?.name}
                <div className="muted">
                  {o.client?.full_name} · {o.origin_zone_code} → {o.destination_zone_code}
                </div>
              </td>
              <td>
                <span className={`badge badge-${o.status}`}>{ORDER_STATUS_LABEL[o.status]}</span>
                {o.cancel_reason && <div className="muted">{o.cancel_reason}</div>}
              </td>
              <td>
                {formatMoney(o.total_amount)}
                <div className="muted">
                  {PAYMENT_LABEL[o.payment_method]} · {o.payment_status} · envío {formatMoney(o.delivery_fee)}
                </div>
              </td>
              <td>
                {!TERMINAL.has(o.status) && (
                  <ActionForm
                    action={cancelOrder}
                    submitLabel="Cancelar"
                    variant="danger"
                    className="form-inline"
                    confirmText="¿Cancelar este pedido?"
                  >
                    <input type="hidden" name="orderId" value={o.id} />
                    <input name="reason" placeholder="Motivo" required minLength={3} maxLength={300} />
                  </ActionForm>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
