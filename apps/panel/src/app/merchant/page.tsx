import { availableTransitions, type OrderStatus } from '@covery/shared';
import { ActionForm } from '@/components/action-form';
import { LiveRefresh } from '@/components/live-refresh';
import { OrderAlerts } from '@/components/order-alerts';
import { webPushPublicKey } from '@/lib/env';
import { formatDateTime, formatMoney, ORDER_STATUS_LABEL, PAYMENT_LABEL } from '@/lib/format';
import { getMyMerchant } from '@/lib/queries/merchant';
import { requireRole } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { advanceOrder, rejectOrder } from './actions';

interface MerchantOrder {
  id: string;
  status: OrderStatus;
  payment_method: string;
  payment_status: string;
  destination_zone_code: string;
  is_interurban: boolean;
  subtotal_amount: number;
  commission_amount: number;
  total_amount: number;
  cancel_reason: string | null;
  created_at: string;
}

interface OrderItem {
  order_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
}

const ACTION_LABEL: Record<string, string> = {
  merchant_accept_order: 'Aceptar',
  merchant_start_preparing: 'Empezar a preparar',
  merchant_mark_ready: 'Marcar listo',
};

function awaitingPayment(order: MerchantOrder): boolean {
  return order.payment_method === 'TRANSFER_MP' && order.payment_status === 'PENDING';
}

export default async function MerchantOrdersPage() {
  const session = await requireRole(['merchant']);
  const merchant = await getMyMerchant(session.userId);
  if (!merchant) return <p>No encontramos tu comercio.</p>;

  const supabase = await createClient();
  // Vista sin domicilio del cliente (ver migración de políticas RLS).
  const { data: orders, error } = await supabase
    .from('merchant_orders')
    .select('id, status, payment_method, payment_status, destination_zone_code, is_interurban, subtotal_amount, commission_amount, total_amount, cancel_reason, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;

  const list = (orders ?? []) as MerchantOrder[];
  const { data: items } = list.length
    ? await supabase
        .from('order_items')
        .select('order_id, product_name, quantity, unit_price')
        .in('order_id', list.map((o) => o.id))
    : { data: [] };
  const itemsByOrder = Map.groupBy((items ?? []) as OrderItem[], (i) => i.order_id);

  const active = list.filter((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED');
  const finished = list.filter((o) => o.status === 'DELIVERED' || o.status === 'CANCELLED');

  return (
    <>
      <div className="card-head">
        <h1>Pedidos</h1>
        <span className={`badge badge-${merchant.is_open ? 'approved' : 'suspended'}`}>
          {merchant.is_open ? 'Abierto' : 'Cerrado'}
        </span>
      </div>
      <LiveRefresh intervalSec={15} renderedAt={new Date().toISOString()} />
      {merchant.status !== 'approved' && (
        <p className="msg msg-error">Tu comercio todavía no está aprobado: no recibe pedidos.</p>
      )}
      <OrderAlerts vapidPublicKey={webPushPublicKey()} />

      <h2>En curso ({active.length})</h2>
      {active.length === 0 && <p className="muted">No hay pedidos en curso.</p>}
      <div className="grid">
        {active.map((order) => (
          <article key={order.id} className="card">
            <div className="card-head">
              <strong>#{order.id.slice(0, 8)}</strong>
              <span className={`badge badge-${order.status}`}>{ORDER_STATUS_LABEL[order.status]}</span>
            </div>
            <p className="muted">
              {formatDateTime(order.created_at)} · {PAYMENT_LABEL[order.payment_method]} · Destino{' '}
              {order.destination_zone_code}
              {order.is_interurban ? ' (interurbano)' : ''}
            </p>
            <ul className="items">
              {(itemsByOrder.get(order.id) ?? []).map((i) => (
                <li key={i.product_name}>
                  {i.quantity} × {i.product_name} ({formatMoney(i.unit_price)})
                </li>
              ))}
            </ul>
            <p>
              Subtotal {formatMoney(order.subtotal_amount)} · Comisión {formatMoney(order.commission_amount)}
            </p>
            {awaitingPayment(order) && (
              <p>
                <span className="badge badge-pending">Esperando pago de Mercado Pago</span>
              </p>
            )}
            <div className="row">
              {availableTransitions(order.status, 'merchant')
                .filter((t) => t.to !== 'CANCELLED')
                // La base rechaza aceptar pedidos de Mercado Pago sin pagar (PAYMENT_PENDING).
                .filter((t) => !(t.rpc === 'merchant_accept_order' && awaitingPayment(order)))
                .map((t) => (
                  <ActionForm key={t.rpc} action={advanceOrder} submitLabel={ACTION_LABEL[t.rpc] ?? t.rpc} className="form-inline">
                    <input type="hidden" name="orderId" value={order.id} />
                    <input type="hidden" name="rpc" value={t.rpc} />
                  </ActionForm>
                ))}
            </div>
            {order.status === 'CREATED' && (
              <ActionForm action={rejectOrder} submitLabel="Rechazar" variant="danger" className="form-inline">
                <input type="hidden" name="orderId" value={order.id} />
                <input name="reason" placeholder="Motivo (ej.: sin stock)" required minLength={3} maxLength={300} />
              </ActionForm>
            )}
          </article>
        ))}
      </div>

      <h2>Últimos finalizados</h2>
      <table>
        <thead>
          <tr>
            <th>Pedido</th>
            <th>Fecha</th>
            <th>Estado</th>
            <th>Subtotal</th>
            <th>Comisión</th>
          </tr>
        </thead>
        <tbody>
          {finished.map((o) => (
            <tr key={o.id}>
              <td>#{o.id.slice(0, 8)}</td>
              <td>{formatDateTime(o.created_at)}</td>
              <td>
                {ORDER_STATUS_LABEL[o.status]}
                {o.cancel_reason ? ` (${o.cancel_reason})` : ''}
              </td>
              <td>{formatMoney(o.subtotal_amount)}</td>
              <td>{formatMoney(o.commission_amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
