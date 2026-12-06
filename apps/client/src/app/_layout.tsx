import { Loading, SessionProvider, ThemeProvider, useSession } from '@covery/mobile-core/react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { supabase } from '@/lib/supabase';
import { headerOptions, theme } from '@/theme';

export default function RootLayout() {
  return (
    <ThemeProvider colors={theme}>
      <SessionProvider supabase={supabase}>
        <RootStack />
        {/* Texto claro: los encabezados son verde oscuro. */}
        <StatusBar style="light" />
      </SessionProvider>
    </ThemeProvider>
  );
}

function RootStack() {
  const { session, loading } = useSession();
  if (loading) return <Loading />;
  return (
    <Stack screenOptions={{ ...headerOptions, headerBackTitle: 'Volver', contentStyle: { backgroundColor: theme.bg } }}>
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
