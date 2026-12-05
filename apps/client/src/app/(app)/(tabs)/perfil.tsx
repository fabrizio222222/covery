import { ProfileSection, useSession } from '@covery/mobile-core/react';

export default function Perfil() {
  const { supabase } = useSession();
  // scope local: revoca la sesión de este teléfono en el servidor.
  return <ProfileSection onSignOut={async () => void (await supabase.auth.signOut({ scope: 'local' }))} />;
}
