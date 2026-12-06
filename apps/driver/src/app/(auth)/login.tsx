import { Button, LoginForm, Muted, Screen, Title, UsernameLoginForm } from '@covery/mobile-core/react';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '@/theme';

type Mode = 'username' | 'email';

/**
 * Dos formas de entrar, las dos con Supabase Auth:
 *  - Usuario + contraseña: cuentas creadas por COVERY (admin-create-driver).
 *  - Email + contraseña: quien se registró solo y pidió el alta.
 * Entrar no da acceso a nada por sí solo: la app y la base exigen rol
 * repartidor aprobado y cuenta activa.
 */
export default function Login() {
  const [mode, setMode] = useState<Mode>('username');

  return (
    <Screen>
      <Title>COVERY Repartidor</Title>

      <View style={styles.switch} accessibilityRole="tablist">
        <ModeTab label="Usuario" active={mode === 'username'} onPress={() => setMode('username')} />
        <ModeTab label="Email" active={mode === 'email'} onPress={() => setMode('email')} />
      </View>

      {mode === 'username' ? (
        <>
          <Muted>Ingresá con el usuario y la contraseña que te dio COVERY.</Muted>
          <UsernameLoginForm />
        </>
      ) : (
        <>
          <Muted>Ingresá con tu email. Si todavía no tenés cuenta, creala y pedí el alta como repartidor.</Muted>
          <LoginForm />
          <Button label="Crear una cuenta" variant="secondary" onPress={() => router.push('/registro')} />
        </>
      )}
    </Screen>
  );
}

function ModeTab({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`Ingresar con ${label.toLowerCase()}`}
      onPress={onPress}
      style={[styles.tab, active && styles.tabActive]}
    >
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  switch: {
    flexDirection: 'row',
    backgroundColor: theme.mintStrong,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  tab: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: theme.primary },
  tabText: { fontSize: 15, fontWeight: '700', color: theme.primary },
  tabTextActive: { color: theme.primaryText },
});
