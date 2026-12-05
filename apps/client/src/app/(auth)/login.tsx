import { Button, LoginForm, Muted, Screen, Title } from '@covery/mobile-core/react';
import { router } from 'expo-router';

export default function Login() {
  return (
    <Screen>
      <Title>COVERY</Title>
      <Muted>Delivery en El Bolsón y Lago Puelo</Muted>
      <LoginForm />
      <Button label="Crear una cuenta" variant="secondary" onPress={() => router.push('/registro')} />
    </Screen>
  );
}
