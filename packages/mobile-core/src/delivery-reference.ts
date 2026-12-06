/**
 * Lee la referencia de entrega (orders.visual_reference) que arma el checkout
 * de la app de clientes (apps/client/src/lib/checkout-state.tsx →
 * composeReference) y la separa en campos para el repartidor:
 *
 *   "Departamento: Av. San Martín 1234, Barrio Centro · Edificio Torre Lago ·
 *    Depto/piso 3° B · Código de acceso 4589 · Notas: timbre roto"
 *
 * Los pedidos viejos (o escritos a mano) no siguen ese formato: en ese caso
 * devuelve `structured: false` y el texto completo en `raw`.
 * Si cambia el formato en composeReference, actualizar este parser y su test.
 */
export interface DeliveryReference {
  structured: boolean;
  raw: string;
  type: string | null;
  street: string | null;
  neighborhood: string | null;
  building: string | null;
  unit: string | null;
  accessCode: string | null;
  notes: string | null;
}

const TYPES = ['Casa', 'Departamento', 'Oficina', 'Otro'];
const SEP = ' · ';

export function parseDeliveryReference(text: string | null | undefined): DeliveryReference {
  const raw = (text ?? '').trim();
  const empty: DeliveryReference = {
    structured: false,
    raw,
    type: null,
    street: null,
    neighborhood: null,
    building: null,
    unit: null,
    accessCode: null,
    notes: null,
  };

  const head = /^([^:]+): (.*)$/.exec(raw.split(SEP)[0] ?? '');
  if (!head || !TYPES.includes(head[1] ?? '')) return empty;

  const result: DeliveryReference = { ...empty, structured: true, type: head[1] ?? null };

  // "calle, barrio": el barrio es lo que va después de la última coma.
  const place = (head[2] ?? '').trim();
  const comma = place.lastIndexOf(', ');
  if (comma > 0) {
    result.street = place.slice(0, comma).trim() || null;
    result.neighborhood = place.slice(comma + 2).trim() || null;
  } else {
    result.street = place || null;
  }

  const parts = raw.split(SEP).slice(1);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? '';
    if (part.startsWith('Notas: ')) {
      // Las notas son lo último y pueden contener " · ": tomar todo el resto.
      result.notes = [part.slice('Notas: '.length), ...parts.slice(i + 1)].join(SEP).trim() || null;
      break;
    }
    if (part.startsWith('Edificio ')) result.building = part.slice('Edificio '.length).trim() || null;
    else if (part.startsWith('Depto/piso ')) result.unit = part.slice('Depto/piso '.length).trim() || null;
    else if (part.startsWith('Código de acceso ')) result.accessCode = part.slice('Código de acceso '.length).trim() || null;
  }
  return result;
}
