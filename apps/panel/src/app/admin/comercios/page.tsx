import { ActionForm } from '@/components/action-form';
import { APPROVAL_LABEL, formatDateTime } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { reviewMerchant } from '../actions';

interface Row {
  id: string;
  name: string;
  category: string;
  status: string;
  commission_rate: number;
  is_open: boolean;
  created_at: string;
  owner: { full_name: string; phone: string | null } | null;
  zone: { name: string } | null;
}

export default async function AdminMerchantsPage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('merchants')
    .select(
      'id, name, category, status, commission_rate, is_open, created_at, owner:profiles!merchants_owner_id_fkey(full_name, phone), zone:zones(name)',
    )
    .order('status', { ascending: false }) // suspendidos y pendientes antes que aprobados
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];

  return (
    <>
      <h1>Comercios</h1>
      <table>
        <thead>
          <tr>
            <th>Comercio</th>
            <th>Dueño</th>
            <th>Zona</th>
            <th>Estado</th>
            <th>Acciones</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id}>
              <td>
                <strong>{m.name}</strong>
                <div className="muted">
                  {m.category} · alta {formatDateTime(m.created_at)}
                </div>
              </td>
              <td>
                {m.owner?.full_name}
                <div className="muted">{m.owner?.phone ?? 'sin teléfono'}</div>
              </td>
              <td>{m.zone?.name}</td>
              <td>
                <span className={`badge badge-${m.status}`}>{APPROVAL_LABEL[m.status]}</span>
                <div className="muted">
                  Comisión {m.commission_rate}% · {m.is_open ? 'abierto' : 'cerrado'}
                </div>
              </td>
              <td>
                <div className="row">
                  <ActionForm action={reviewMerchant} submitLabel={m.status === 'approved' ? 'Guardar comisión' : 'Aprobar'} className="form-inline">
                    <input type="hidden" name="merchantId" value={m.id} />
                    <input type="hidden" name="status" value="approved" />
                    <input name="commissionRate" type="number" min={0} max={100} step="0.01" defaultValue={m.commission_rate} aria-label="Comisión %" />
                  </ActionForm>
                  {m.status !== 'suspended' && (
                    <ActionForm
                      action={reviewMerchant}
                      submitLabel="Suspender"
                      variant="danger"
                      className="form-inline"
                      confirmText={`¿Suspender ${m.name}? Dejará de recibir pedidos.`}
                    >
                      <input type="hidden" name="merchantId" value={m.id} />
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
