import { boundaryToText, ZONE_PROVINCES } from '@covery/shared';
import { ActionForm } from '@/components/action-form';
import { formatMoney } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { createZone, updateZone } from '../actions';

interface Zone {
  id: string;
  code: string;
  name: string;
  province: string;
  boundary_geojson: unknown;
  local_base_fee: number;
  local_per_km_fee: number;
  interurban_base_fee: number;
  interurban_per_km_fee: number;
  interurban_min_order: number;
  weather_surcharge_active: boolean;
  weather_surcharge_amount: number;
  is_active: boolean;
  merchant_count: number;
}

const BOUNDARY_HELP =
  'Un vértice por línea: "latitud, longitud" (ej.: -41.9640, -71.5330). Mínimo 3, máximo 200. ' +
  'También podés pegar un GeoJSON de tipo Polygon (por ejemplo, dibujado en geojson.io).';

function FeeFields({ zone }: { zone?: Zone }) {
  const fee = (name: string, label: string, value: number | undefined, fallback: number) => (
    <label>
      {label}
      <input name={name} type="number" min={0} max={1000000} step="0.01" defaultValue={value ?? fallback} required />
    </label>
  );
  return (
    <div className="grid">
      {fee('localBaseFee', 'Envío local: base ($)', zone?.local_base_fee, 2000)}
      {fee('localPerKmFee', 'Envío local: por km ($)', zone?.local_per_km_fee, 400)}
      {fee('interurbanBaseFee', 'Interurbano: base ($)', zone?.interurban_base_fee, 5500)}
      {fee('interurbanPerKmFee', 'Interurbano: por km ($)', zone?.interurban_per_km_fee, 700)}
      {fee('interurbanMinOrder', 'Interurbano: pedido mínimo ($)', zone?.interurban_min_order, 20000)}
    </div>
  );
}

export default async function AdminZonesPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('admin_list_zones');
  if (error) throw error;
  const zones = (data ?? []) as Zone[];

  return (
    <>
      <h1>Zonas</h1>
      <p className="muted">
        Las zonas activas no pueden superponerse. Los cambios de tarifas quedan registrados en la auditoría y se aplican
        a los pedidos nuevos (los existentes conservan su precio).
      </p>

      {zones.map((z) => (
        <section key={z.id} className="card">
          <div className="card-head">
            <h2>
              {z.name} <span className="muted">({z.code})</span>
            </h2>
            <span className={`badge badge-${z.is_active ? 'approved' : 'suspended'}`}>
              {z.is_active ? 'Activa' : 'Inactiva'}
            </span>
          </div>
          <p className="muted">
            {z.province} · {z.merchant_count} comercios · envío local desde {formatMoney(z.local_base_fee)}
            {z.weather_surcharge_active ? ` · recargo por clima ${formatMoney(z.weather_surcharge_amount)}` : ''}
          </p>
          <ActionForm action={updateZone} submitLabel="Guardar zona">
            <input type="hidden" name="zoneId" value={z.id} />
            <label>
              Nombre
              <input name="name" defaultValue={z.name} required minLength={2} maxLength={100} />
            </label>
            <FeeFields zone={z} />
            <div className="row">
              <label className="check">
                <input name="weatherSurchargeActive" type="checkbox" defaultChecked={z.weather_surcharge_active} />
                Recargo por clima activo
              </label>
              <label>
                Recargo por clima ($)
                <input
                  name="weatherSurchargeAmount"
                  type="number"
                  min={0}
                  max={1000000}
                  step="0.01"
                  defaultValue={z.weather_surcharge_amount}
                  required
                />
              </label>
            </div>
            <label className="check">
              <input name="isActive" type="checkbox" defaultChecked={z.is_active} />
              Zona activa (si la desactivás, sus comercios dejan de aparecer y no se aceptan pedidos)
            </label>
            <details>
              <summary>Límite de la zona</summary>
              <label className="check">
                <input name="changeBoundary" type="checkbox" />
                Modificar límite
              </label>
              <label>
                Vértices
                <textarea name="boundary" rows={6} defaultValue={boundaryToText(z.boundary_geojson)} />
              </label>
              <p className="muted">{BOUNDARY_HELP}</p>
            </details>
          </ActionForm>
        </section>
      ))}

      <section className="card">
        <h2>Nueva zona</h2>
        <ActionForm action={createZone} submitLabel="Crear zona">
          <div className="row">
            <label>
              Código
              <input name="code" required pattern="[A-Za-z0-9_]{2,40}" placeholder="NODO_BOLSON" maxLength={40} />
            </label>
            <label>
              Nombre
              <input name="name" required minLength={2} maxLength={100} />
            </label>
            <label>
              Provincia
              <select name="province" required defaultValue="">
                <option value="" disabled>
                  Elegí una
                </option>
                {ZONE_PROVINCES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <FeeFields />
          <label>
            Límite (vértices)
            <textarea name="boundary" rows={6} required />
          </label>
          <p className="muted">{BOUNDARY_HELP}</p>
        </ActionForm>
      </section>
    </>
  );
}
