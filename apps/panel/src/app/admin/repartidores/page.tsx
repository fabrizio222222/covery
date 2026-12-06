import type { OrderStatus } from '@covery/shared';
import { ActionForm } from '@/components/action-form';
import { LiveRefresh } from '@/components/live-refresh';
import { APPROVAL_LABEL, formatDateTime, formatMoney, ORDER_STATUS_LABEL } from '@/lib/format';
import { agoLabel, driverPresence, PRESENCE_BADGE, PRESENCE_LABEL } from '@/lib/presence';
import { createClient } from '@/lib/supabase/server';
import { createDriverLogin, reviewDriver, settleDriverCash } from '../actions';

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
  const renderedAt = new Date();
  const now = renderedAt.getTime();

  // Pedido en curso de cada repartidor (la misma fuente que ve el repartidor).
  const { data: activeData, error: activeError } = await supabase
    .from('orders')
    .select('id, driver_id, status')
    .in('status', ['ASSIGNED_TO_DRIVER', 'PICKED_UP'])
    .not('driver_id', 'is', null);
  if (activeError) throw activeError;
  const activeByDriver = new Map(
    ((activeData ?? []) as { id: string; driver_id: string; status: OrderStatus }[]).map((o) => [o.driver_id, o]),
  );

  const { data: zoneData, error: zoneError } = await supabase.from('zones').select('id, name').order('name');
  if (zoneError) throw zoneError;
  const zones = (zoneData ?? []) as { id: string; name: string }[];

  return (
    <>
      <h1>Repartidores</h1>
      <LiveRefresh intervalSec={10} renderedAt={renderedAt.toISOString()} />

      <section className="card driver-signup" aria-labelledby="alta-repartidor">
        <div className="card-head">
          <h2 id="alta-repartidor">Alta de repartidor</h2>
          <span className="muted">Queda aprobado y entra a la app con usuario y contraseña.</span>
        </div>
        {zones.length === 0 ? (
          <p className="msg msg-error">Primero cargá una zona en Zonas.</p>
        ) : (
          <ActionForm action={createDriverLogin} submitLabel="Crear repartidor" className="form driver-signup-form">
            <div className="driver-signup-grid">
              <label>
                Nombre de usuario
                <input
                  name="username"
                  required
                  minLength={3}
                  maxLength={30}
                  pattern="[A-Za-z0-9][A-Za-z0-9._]{2,29}"
                  title="3 a 30 caracteres: letras, números, punto y guion bajo"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="juanp"
                />
                <span className="muted">Letras, números, punto y guion bajo. Se guarda en minúsculas.</span>
              </label>
              <label>
                Contraseña inicial
                <input
                  name="password"
                  type="password"
                  required
                  minLength={10}
                  maxLength={72}
                  pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{10,72}"
                  title="Mínimo 10 caracteres, con minúscula, mayúscula y número"
                  autoComplete="new-password"
                />
                <span className="muted">Mínimo 10, con minúscula, mayúscula y número. El repartidor puede conservarla.</span>
              </label>
              <label>
                Nombre completo
                <input name="fullName" required maxLength={100} autoComplete="off" placeholder="Juan Pérez" />
              </label>
              <label>
                Zona
                <select name="zoneId" required defaultValue="">
                  <option value="" disabled>
                    Elegí una zona
                  </option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Vehículo
                <select name="vehicleType" required defaultValue="">
                  <option value="" disabled>
                    Elegí un vehículo
                  </option>
                  <option value="MOTO">Moto</option>
                  <option value="AUTO">Auto</option>
                  <option value="BICI">Bici</option>
                </select>
              </label>
            </div>
          </ActionForm>
        )}
      </section>

      <h2>Repartidores registrados</h2>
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
                {d.status === 'approved' && (() => {
                  const presence = driverPresence(d.is_online, d.location_updated_at, now);
                  const active = activeByDriver.get(d.id);
                  return (
                    <>
                      <div>
                        <span className={`badge ${PRESENCE_BADGE[presence]}`}>{PRESENCE_LABEL[presence]}</span>
                      </div>
                      <div className="muted" title={d.location_updated_at ? formatDateTime(d.location_updated_at) : undefined}>
                        Última ubicación {agoLabel(d.location_updated_at, now)}
                      </div>
                      {active && (
                        <div className="muted">
                          Pedido #{active.id.slice(0, 8)} · {ORDER_STATUS_LABEL[active.status]}
                        </div>
                      )}
                    </>
                  );
                })()}
              </td>
              <td>
                <span className={d.cash_on_hand >= d.cash_limit ? 'msg-error' : undefined}>
                  {formatMoney(d.cash_on_hand)} / {formatMoney(d.cash_limit)}
                </span>
                {d.cash_on_hand >= d.cash_limit && <div className="muted">En el límite: no puede tomar pedidos en efectivo.</div>}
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
