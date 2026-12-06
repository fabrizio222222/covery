import { Body, Button, Loading, Notice, Screen, Title, useProfile } from '@covery/mobile-core/react';
import { Stack } from 'expo-router';
import { CartProvider } from '@/lib/cart';
import { CheckoutProvider } from '@/lib/checkout-state';
import { supabase } from '@/lib/supabase';
import { headerOptions, theme } from '@/theme';

/**
 * Puerta de rol. La seguridad real está en la base (RLS + RPC); esto solo
 * evita mostrar una app que no corresponde. El rol sale de profiles.
 */
export default function AppLayout() {
  const profile = useProfile();

  if (profile.loading) return <Loading />;
  if (profile.error || !profile.data) {
    return (
      <Blocked title="No pudimos cargar tu cuenta" text="Revisá tu conexión y probá de nuevo." retry={profile.reload} />
    );
  }
  if (profile.data.status !== 'active') {
    return <Blocked title="Cuenta suspendida" text="Si creés que es un error, escribinos a soporte." />;
  }
  if (profile.data.role !== 'client') {
    return (
      <Blocked
        title="Esta app es para clientes"
        text="Si sos repartidor, usá COVERY Repartidor. Los comercios y administradores usan el panel web."
      />
    );
  }

  return (
    <CartProvider>
      <CheckoutProvider>
        <Stack screenOptions={{ ...headerOptions, headerBackTitle: 'Volver', contentStyle: { backgroundColor: theme.bg } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="comercio/[id]" options={{ title: 'Comercio' }} />
          <Stack.Screen name="producto/[id]" options={{ title: 'Producto' }} />
          <Stack.Screen name="direccion" options={{ title: 'Dirección de entrega' }} />
          <Stack.Screen name="pago" options={{ title: 'Método de pago' }} />
          <Stack.Screen name="checkout" options={{ title: 'Confirmar pedido' }} />
          <Stack.Screen name="pedido/[id]" options={{ title: 'Seguimiento del pedido' }} />
        </Stack>
      </CheckoutProvider>
    </CartProvider>
  );
}

function Blocked({ title, text, retry }: { title: string; text: string; retry?: () => void }) {
  return (
    <Screen>
      <Title>{title}</Title>
      <Body>{text}</Body>
      {retry ? <Button label="Reintentar" onPress={retry} /> : null}
      <Notice>Podés cerrar sesión e ingresar con otra cuenta.</Notice>
      <Button label="Cerrar sesión" variant="secondary" onPress={() => void supabase.auth.signOut({ scope: 'local' })} />
    </Screen>
  );
}
