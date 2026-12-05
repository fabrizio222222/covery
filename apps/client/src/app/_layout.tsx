import { Loading, SessionProvider, useSession } from '@covery/mobile-core/react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { supabase } from '@/lib/supabase';

export default function RootLayout() {
  return (
    <SessionProvider supabase={supabase}>
      <RootStack />
      <StatusBar style="dark" />
    </SessionProvider>
  );
}

function RootStack() {
  const { session, loading } = useSession();
  if (loading) return <Loading />;
  return (
    <Stack screenOptions={{ headerBackTitle: 'Volver' }}>
      {/* Sin sesión solo existen las pantallas de acceso; con sesión, solo la app. */}
      <Stack.Protected guard={!session}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="(app)" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Screen name="auth/callback" options={{ title: 'Confirmando cuenta' }} />
    </Stack>
  );
}
