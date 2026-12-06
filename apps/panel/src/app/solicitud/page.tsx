import { redirect } from 'next/navigation';
import { Nav } from '@/components/nav';
import { ActionForm } from '@/components/action-form';
import { APPROVAL_LABEL } from '@/lib/format';
import { getMyMerchant } from '@/lib/queries/merchant';
import { requireRole } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { requestMerchant } from './actions';

const CATEGORY_LABEL = { GASTRONOMY: 'Gastronomía', MARKET: 'Almacén / mercado', PHARMACY: 'Farmacia' } as const;

export default async function MerchantRequestPage() {
  const session = await requireRole(['client', 'merchant']);
  // Un comercio ya aprobado no tiene nada que hacer acá: va a su panel.
  if (session.role === 'merchant') redirect('/merchant');
  const existing = await getMyMerchant(session.userId);

  const supabase = await createClient();

  // El acceso al panel lo da profiles.role, no merchants.status. Si el comercio
  // ya está aprobado pero el rol quedó en 'client' (p. ej. se aprobó editando
  // la tabla), la base alinea el rol y el usuario entra directo al panel.
  let roleSyncFailed = false;
  if (existing?.status === 'approved') {
    const { data: isMerchant, error } = await supabase.rpc('sync_my_merchant_role');
    if (isMerchant === true) redirect('/merchant');
    if (error) console.error('[solicitud] sync_my_merchant_role', error);
    roleSyncFailed = true;
  }

  const { data: zones } = await supabase.from('zones').select('id, name').order('name');

  return (
    <>
      <Nav title="Alta de comercio" userName={session.fullName} links={[]} />
      <main className="narrow">
        {existing ? (
          <div className="card">
            <h1>Solicitud enviada</h1>
            <p>
              {existing.name}: <span className={`badge badge-${existing.status}`}>{APPROVAL_LABEL[existing.status]}</span>
            </p>
            {roleSyncFailed ? (
              <p className="msg msg-error">
                Tu comercio está aprobado, pero no pudimos habilitar tu acceso al panel. Probá de nuevo en unos minutos o
                contactá a COVERY.
              </p>
            ) : (
              <p className="muted">Cuando un administrador apruebe el comercio vas a poder gestionarlo desde este panel.</p>
            )}
          </div>
        ) : (
          <div className="card">
            <h1>Dar de alta mi comercio</h1>
            <ActionForm action={requestMerchant} submitLabel="Enviar solicitud">
              <label>
                Nombre del comercio
                <input name="name" required minLength={2} maxLength={120} />
              </label>
              <label>
                Rubro
                <select name="category" required defaultValue="">
                  <option value="" disabled>
                    Elegí una opción
                  </option>
                  {Object.entries(CATEGORY_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Zona
                <select name="zoneId" required defaultValue="">
                  <option value="" disabled>
                    Elegí una zona
                  </option>
                  {(zones ?? []).map((z: { id: string; name: string }) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row">
                <label>
                  Latitud
                  <input name="lat" type="number" step="any" min={-90} max={90} required placeholder="-41.9640" />
                </label>
                <label>
                  Longitud
                  <input name="lng" type="number" step="any" min={-180} max={180} required placeholder="-71.5330" />
                </label>
              </div>
              <p className="muted">Podés copiar las coordenadas desde Google Maps (clic derecho sobre el local).</p>
              <label>
                Referencia visual
                <input name="visualReference" required minLength={3} maxLength={300} placeholder="Frente a la plaza, portón verde" />
              </label>
            </ActionForm>
          </div>
        )}
      </main>
    </>
  );
}
