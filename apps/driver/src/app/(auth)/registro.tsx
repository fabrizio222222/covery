import { Muted, Screen, SignUpForm, Title } from '@covery/mobile-core/react';
import * as Linking from 'expo-linking';

export default function Registro() {
  return (
    <Screen>
      <Title>Crear cuenta</Title>
      <Muted>Después de confirmar tu email vas a poder pedir el alta como repartidor.</Muted>
      <SignUpForm redirectTo={Linking.createURL('auth/callback')} />
    </Screen>
  );
}
