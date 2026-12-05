import { ProfileSection, useSession } from '@covery/mobile-core/react';
import { useDriver } from '@/lib/driver';

export default function Perfil() {
  const { supabase } = useSession();
  const { online, setOnline } = useDriver();
  return (
    <ProfileSection
      onSignOut={async () => {
        // Primero desconectarse: no queda figurando disponible con el teléfono cerrado.
        if (online) await setOnline(false);
        await supabase.auth.signOut({ scope: 'local' });
      }}
    />
  );
}
