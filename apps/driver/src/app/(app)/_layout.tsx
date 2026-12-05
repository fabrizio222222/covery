import { friendlyMessage } from '@covery/mobile-core';
import { Body, Button, Loading, Notice, Screen, Title, useProfile, useRemoteData, useSession } from '@covery/mobile-core/react';
import { Stack } from 'expo-router';
import { SolicitudScreen } from '@/components/solicitud';
import { DriverProvider, type DriverRow } from '@/lib/driver';

/**
 * Puerta de rol del repartidor. Decide qué ver según la BASE:
 *   cliente sin solicitud → formulario de alta
 *   solicitud pendiente   → aviso de revisión
 *   repartidor aprobado   → la app
 * La seguridad real está en las RPC (exigen rol driver y estado approved).
 */
export default function AppLayout() {
  const { supabase, session } = useSession();
  const profile = useProfile();
  const userId = session?.user.id ?? null;
  const driver = useRemoteData(
    async () => {
      if (!userId) return null;
      // Sin current_location: el repartidor no necesita leer su propia posición.
      const { data, error } = await supabase
        .from('drivers')
        .select('id, zone_id, vehicle_type, status, is_online, cash_on_hand, cash_limit')
        .eq('id', userId)
        .maybeSingle();
      if (error) throw error;
      return data ? ({ ...data, cash_on_hand: Number(data.cash_on_hand), cash_limit: Number(data.cash_limit) } as DriverRow) : null;
    },
    { key: userId },
  );
  const reload = () => {
    profile.reload();
    driver.reload();
  };

  if (profile.loading || driver.loading) return <Loading />;
  // Un error al REFRESCAR conserva los datos anteriores: no se desmonta la app
  // (eso cortaría el envío de ubicación de un repartidor conectado).
  if (!profile.data || driver.data === undefined) {
    return <Blocked title="No pudimos cargar tu cuenta" text={friendlyMessage(profile.error ?? driver.error)} retry={reload} />;
  }
  if (profile.data.status !== 'active') {
    return <Blocked title="Cuenta suspendida" text="Si creés que es un error, escribinos a soporte." />;
  }

  const role = profile.data.role;
  const row = driver.data;

  if (role === 'driver' && row?.status === 'approved') {
    return (
      <DriverProvider initial={row} reload={driver.reload}>
        <Stack screenOptions={{ headerBackTitle: 'Volver' }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="pedido-activo" options={{ title: 'Pedido en curso' }} />
        </Stack>
      </DriverProvider>
    );
  }
  if (row?.status === 'suspended') {
    return <Blocked title="Cuenta de repartidor suspendida" text="Comunicate con el administrador de COVERY." />;
  }
  if (row?.status === 'pending') {
    return (
      <Blocked
        title="Solicitud en revisión"
        text="Te avisamos cuando un administrador apruebe tu cuenta. Podés volver a revisar acá."
        retry={reload}
      />
    );
  }
  if (role === 'client' && !row) return <SolicitudScreen onSent={reload} />;

  return (
    <Blocked
      title="Esta app es para repartidores"
      text="Los clientes usan la app COVERY. Los comercios y administradores usan el panel web."
    />
  );
}

function Blocked({ title, text, retry }: { title: string; text: string; retry?: () => void }) {
  const { supabase } = useSession();
  return (
    <Screen>
      <Title>{title}</Title>
      <Body>{text}</Body>
      {retry ? <Button label="Actualizar" onPress={retry} /> : null}
      <Notice>Podés cerrar sesión e ingresar con otra cuenta.</Notice>
      <Button label="Cerrar sesión" variant="secondary" onPress={() => void supabase.auth.signOut({ scope: 'local' })} />
    </Screen>
  );
}
