import { Button, LoginForm, Muted, Screen, Title } from '@covery/mobile-core/react';
import { router } from 'expo-router';

export default function Login() {
  return (
    <Screen>
      <Title>COVERY Repartidor</Title>
      <Muted>Ingresá con tu cuenta. Si todavía no tenés una, creala y pedí el alta como repartidor.</Muted>
      <LoginForm />
      <Button label="Crear una cuenta" variant="secondary" onPress={() => router.push('/registro')} />
    </Screen>
  );
}
