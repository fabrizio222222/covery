import { ActionForm } from '@/components/action-form';
import { formatDateTime, formatMoney, ORDER_STATUS_LABEL, PAYMENT_LABEL } from '@/lib/format';
import { LiveRefresh } from '@/components/live-refresh';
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

interface PaymentReview {
  mp_payment_id: number;
  order_id: string | null;
  status: string;
  transaction_amount: number | null;
  currency_id: string | null;
  outcome: string;
  last_seen_at: string;
}

/** Pagos que requieren acción manual de un admin (en general, una devolución en MP). */
const REVIEW_OUTCOMES = ['order_cancelled', 'duplicate_payment', 'amount_mismatch', 'reversed'];

const OUTCOME_LABEL: Record<string, string> = {
  order_cancelled: 'Pagó un pedido cancelado: devolver el dinero',
  duplicate_payment: 'Pago duplicado: devolver el dinero',
  amount_mismatch: 'Monto o moneda no coinciden con el pedido',
  reversed: 'Pago devuelto o contracargado después de aplicarse',
};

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

  const { data: reviewData, error: reviewError } = await supabase
    .from('mp_payments')
    .select('mp_payment_id, order_id, status, transaction_amount, currency_id, outcome, last_seen_at')
    .in('outcome', REVIEW_OUTCOMES)
    .order('last_seen_at', { ascending: false })
    .limit(50);
  if (reviewError) throw reviewError;
  const reviews = (reviewData ?? []) as PaymentReview[];

  return (
    <>
      <h1>Pedidos</h1>
      <LiveRefresh intervalSec={10} renderedAt={new Date().toISOString()} />
      {reviews.length > 0 && (
        <section className="card">
          <h2>Pagos de Mercado Pago a revisar ({reviews.length})</h2>
          <p className="muted">Resolvelos desde tu cuenta de Mercado Pago (por ejemplo, devolviendo el pago).</p>
          <table>
            <thead>
              <tr>
                <th>Pago MP</th>
                <th>Pedido</th>
                <th>Monto</th>
                <th>Motivo</th>
                <th>Última notificación</th>
              </tr>
            </thead>
            <tbody>
              {reviews.map((p) => (
                <tr key={p.mp_payment_id}>
                  <td>{p.mp_payment_id}</td>
                  <td>{p.order_id ? `#${p.order_id.slice(0, 8)}` : '—'}</td>
                  <td>
                    {formatMoney(p.transaction_amount)} {p.currency_id}
                  </td>
                  <td>{OUTCOME_LABEL[p.outcome] ?? p.outcome}</td>
                  <td>{formatDateTime(p.last_seen_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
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
