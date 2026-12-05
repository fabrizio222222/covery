import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';

export default async function AdminHome() {
  const supabase = await createClient();
  const count = async (table: string, apply: (q: any) => any) => {
    const { count: n } = await apply(supabase.from(table).select('id', { count: 'exact', head: true }));
    return n ?? 0;
  };

  const [pendingMerchants, pendingDrivers, activeOrders, onlineDrivers] = await Promise.all([
    count('merchants', (q) => q.eq('status', 'pending')),
    count('drivers', (q) => q.eq('status', 'pending')),
    count('orders', (q) => q.not('status', 'in', '(DELIVERED,CANCELLED)')),
    count('drivers', (q) => q.eq('is_online', true)),
  ]);

  return (
    <>
      <h1>Resumen</h1>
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
        <Link className="card" href="/admin/repartidores">
          <strong>{onlineDrivers}</strong> repartidores conectados
        </Link>
      </div>
    </>
  );
}
