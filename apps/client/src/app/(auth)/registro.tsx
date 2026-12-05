import { Muted, Screen, SignUpForm, Title } from '@covery/mobile-core/react';
import * as Linking from 'expo-linking';

export default function Registro() {
  return (
    <Screen>
      <Title>Crear cuenta</Title>
      <Muted>Abrí el email de confirmación en este mismo teléfono.</Muted>
      <SignUpForm redirectTo={Linking.createURL('auth/callback')} />
    </Screen>
  );
}
