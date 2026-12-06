import Link from 'next/link';
import { LiveRefresh } from '@/components/live-refresh';
import { LOCATION_FRESH_MS } from '@/lib/presence';
import { createClient } from '@/lib/supabase/server';

export default async function AdminHome() {
  const supabase = await createClient();
  const count = async (table: string, apply: (q: any) => any) => {
    const { count: n } = await apply(supabase.from(table).select('id', { count: 'exact', head: true }));
    return n ?? 0;
  };

  const renderedAt = new Date();
  const freshSince = new Date(renderedAt.getTime() - LOCATION_FRESH_MS).toISOString();
  const [pendingMerchants, pendingDrivers, activeOrders, onlineDrivers, liveDrivers, readyOrders] = await Promise.all([
    count('merchants', (q) => q.eq('status', 'pending')),
    count('drivers', (q) => q.eq('status', 'pending')),
    count('orders', (q) => q.not('status', 'in', '(DELIVERED,CANCELLED)')),
    count('drivers', (q) => q.eq('status', 'approved').eq('is_online', true)),
    // Mismo criterio que /admin/repartidores (lib/presence.ts).
    count('drivers', (q) => q.eq('status', 'approved').eq('is_online', true).gte('location_updated_at', freshSince)),
    count('orders', (q) => q.eq('status', 'READY_FOR_PICKUP').is('driver_id', null)),
  ]);

  return (
    <>
      <h1>Resumen</h1>
      <LiveRefresh intervalSec={10} renderedAt={renderedAt.toISOString()} />
      <div className="grid">
        <Link className="card" href="/admin/comercios">
          <strong>{pendingMerchants}</strong> comercios pendientes de aprobación
        </Link>
        <Link className="card" href="/admin/repartidores">
          <strong>{pendingDrivers}</strong> repartidores pendientes de aprobación
        </Link>
        <Link className="card" href="/admin/pedidos">
          <strong>{activeOrders}</strong> pedidos en curso
        </Link>
        <Link className="card" href="/admin/pedidos">
          <strong>{readyOrders}</strong> pedidos listos esperando repartidor
        </Link>
        <Link className="card" href="/admin/repartidores">
          <strong>{liveDrivers}</strong> repartidores con ubicación activa
          {onlineDrivers > liveDrivers && (
            <div className="muted">{onlineDrivers - liveDrivers} figuran conectados pero sin señal hace más de 3 min</div>
          )}
        </Link>
      </div>
    </>
  );
}
