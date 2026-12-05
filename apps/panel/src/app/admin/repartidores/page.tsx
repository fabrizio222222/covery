import { ActionForm } from '@/components/action-form';
import { APPROVAL_LABEL, formatDateTime, formatMoney } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { reviewDriver, settleDriverCash } from '../actions';

interface Row {
  id: string;
  vehicle_type: string;
  status: string;
  is_online: boolean;
  cash_on_hand: number;
  cash_limit: number;
  location_updated_at: string | null;
  profile: { full_name: string; phone: string | null } | null;
  zone: { name: string } | null;
}

export default async function AdminDriversPage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('drivers')
    .select(
      'id, vehicle_type, status, is_online, cash_on_hand, cash_limit, location_updated_at, profile:profiles!drivers_id_fkey(full_name, phone), zone:zones(name)',
    )
    .order('status', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];

  return (
    <>
      <h1>Repartidores</h1>
      <table>
        <thead>
          <tr>
            <th>Repartidor</th>
            <th>Zona</th>
            <th>Estado</th>
            <th>Efectivo</th>
            <th>Acciones</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td>
                <strong>{d.profile?.full_name}</strong>
                <div className="muted">
                  {d.vehicle_type} · {d.profile?.phone ?? 'sin teléfono'}
                </div>
              </td>
              <td>{d.zone?.name}</td>
              <td>
                <span className={`badge badge-${d.status}`}>{APPROVAL_LABEL[d.status]}</span>
                <div className="muted">
                  {d.is_online ? 'Conectado' : 'Desconectado'} · ubicación {formatDateTime(d.location_updated_at)}
                </div>
              </td>
              <td>
                {formatMoney(d.cash_on_hand)} / {formatMoney(d.cash_limit)}
                {d.cash_on_hand > 0 && (
                  <ActionForm
                    action={settleDriverCash}
                    submitLabel="Registrar rendición"
                    variant="secondary"
                    className="form-inline"
                    confirmText="¿Confirmás que recibiste este efectivo?"
                  >
                    <input type="hidden" name="driverId" value={d.id} />
                    <input name="amount" type="number" min="0.01" max={d.cash_on_hand} step="0.01" defaultValue={d.cash_on_hand} aria-label="Monto rendido" required />
                  </ActionForm>
                )}
              </td>
              <td>
                <div className="row">
                  {d.status !== 'approved' && (
                    <ActionForm action={reviewDriver} submitLabel="Aprobar" className="form-inline">
                      <input type="hidden" name="driverId" value={d.id} />
                      <input type="hidden" name="status" value="approved" />
                    </ActionForm>
                  )}
                  {d.status !== 'suspended' && (
                    <ActionForm
                      action={reviewDriver}
                      submitLabel="Suspender"
                      variant="danger"
                      className="form-inline"
                      confirmText="¿Suspender a este repartidor? Se desconectará de inmediato."
                    >
                      <input type="hidden" name="driverId" value={d.id} />
                      <input type="hidden" name="status" value="suspended" />
                    </ActionForm>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
