import { ActionForm } from '@/components/action-form';
import { APPROVAL_LABEL } from '@/lib/format';
import { getMyMerchant } from '@/lib/queries/merchant';
import { requireRole } from '@/lib/session';
import { updateMerchant } from '../actions';

export default async function MerchantSettingsPage() {
  const session = await requireRole(['merchant']);
  const merchant = await getMyMerchant(session.userId);
  if (!merchant) return <p>No encontramos tu comercio.</p>;

  return (
    <>
      <h1>Mi comercio</h1>
      <div className="card">
        <p>
          Estado: <span className={`badge badge-${merchant.status}`}>{APPROVAL_LABEL[merchant.status]}</span> · Comisión:{' '}
          {merchant.commission_rate}%
        </p>
        <p className="muted">La comisión, la zona y la ubicación solo las modifica un administrador.</p>
      </div>

      {merchant.status === 'suspended' ? (
        <p className="msg msg-error">El comercio está suspendido. Contactá a COVERY.</p>
      ) : (
        <div className="card">
          <ActionForm action={updateMerchant} submitLabel="Guardar">
            <label>
              Nombre
              <input name="name" defaultValue={merchant.name} required minLength={2} maxLength={120} />
            </label>
            <label>
              Tiempo de preparación (minutos)
              <input name="prepTimeMinutes" type="number" min={1} max={240} defaultValue={merchant.prep_time_minutes} required />
            </label>
            <label>
              Referencia visual para el repartidor
              <input name="visualReference" defaultValue={merchant.visual_reference} required minLength={3} maxLength={300} />
            </label>
            <label className="check">
              <input name="isOpen" type="checkbox" defaultChecked={merchant.is_open} />
              Abierto (recibiendo pedidos)
            </label>
          </ActionForm>
        </div>
      )}
    </>
  );
}
