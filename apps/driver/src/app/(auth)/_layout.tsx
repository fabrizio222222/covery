import { Stack } from 'expo-router';
import { headerOptions, theme } from '@/theme';

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ ...headerOptions, headerBackTitle: 'Volver', contentStyle: { backgroundColor: theme.bg } }}>
      <Stack.Screen name="login" options={{ title: 'Ingresar' }} />
      <Stack.Screen name="registro" options={{ title: 'Crear cuenta' }} />
    </Stack>
  );
}
