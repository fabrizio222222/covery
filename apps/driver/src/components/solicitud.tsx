import { friendlyMessage } from '@covery/mobile-core';
import {
  Body,
  Button,
  Card,
  Choice,
  Loading,
  Muted,
  Notice,
  Screen,
  Subtitle,
  Title,
  useRemoteData,
  useSession,
} from '@covery/mobile-core/react';
import { requestDriverAccountInput, type VehicleType } from '@covery/shared';
import { useState } from 'react';

const VEHICLES = [
  { value: 'MOTO', label: 'Moto' },
  { value: 'AUTO', label: 'Auto' },
  { value: 'BICI', label: 'Bici' },
] as const;

/** Un cliente pide ser repartidor. Un admin lo aprueba desde el panel. */
export function SolicitudScreen({ onSent }: { onSent: () => void }) {
  const { supabase } = useSession();
  const zones = useRemoteData(async () => {
    const { data, error } = await supabase.from('zones').select('id, name').order('name');
    if (error) throw error;
    return data as { id: string; name: string }[];
  });
  const [vehicle, setVehicle] = useState<VehicleType | null>(null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function send() {
    setMessage(null);
    const parsed = requestDriverAccountInput.safeParse({ vehicleType: vehicle, zoneId });
    if (!parsed.success) return setMessage('Elegí tu vehículo y la zona donde vas a repartir.');
    setSending(true);
    const { error } = await supabase.rpc('request_driver_account', {
      p_vehicle_type: parsed.data.vehicleType,
      p_zone_id: parsed.data.zoneId,
    });
    setSending(false);
    if (error) return setMessage(friendlyMessage(error));
    onSent();
  }

  if (zones.loading) return <Loading />;
  return (
    <Screen>
      <Title>Quiero repartir</Title>
      <Body>Completá tu solicitud. Un administrador la revisa y te habilita.</Body>
      {message ? <Notice tone="error">{message}</Notice> : null}
      <Card>
        <Subtitle>Vehículo</Subtitle>
        <Choice options={VEHICLES} value={vehicle} onChange={setVehicle} />
      </Card>
      <Card>
        <Subtitle>Zona</Subtitle>
        {zones.data && zones.data.length > 0 ? (
          <Choice options={zones.data.map((z) => ({ value: z.id, label: z.name }))} value={zoneId} onChange={setZoneId} />
        ) : (
          <Muted>No hay zonas activas por ahora.</Muted>
        )}
      </Card>
      <Button label="Enviar solicitud" onPress={send} loading={sending} />
    </Screen>
  );
}
