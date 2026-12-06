import { useProfile, useRemoteData, useSession } from '@covery/mobile-core/react';
import { driverUsernameFromEmail, type VehicleType } from '@covery/shared';
import { useDriver } from '@/lib/driver';

export const VEHICLE_LABEL: Record<VehicleType, string> = {
  MOTO: 'Moto',
  AUTO: 'Auto',
  BICI: 'Bici',
};

export interface DriverDetails {
  fullName: string;
  firstName: string;
  initials: string;
  phone: string | null;
  /** Usuario (login con usuario) o null si ingresa con email. */
  username: string | null;
  email: string | null;
  zoneName: string | null;
  /** Fecha de alta como repartidor (drivers.created_at). */
  since: string | null;
}

/**
 * Datos reales del repartidor para el menú, la credencial y el vehículo:
 * profiles (nombre, teléfono), drivers (alta, zona) y zones (nombre).
 * Nada se completa con valores inventados: lo que falta queda en null.
 */
export function useDriverDetails() {
  const { supabase, session } = useSession();
  const { driver } = useDriver();
  const profile = useProfile();

  const extra = useRemoteData(
    async () => {
      const [zone, row] = await Promise.all([
        supabase.from('zones').select('name').eq('id', driver.zone_id).maybeSingle(),
        supabase.from('drivers').select('created_at').eq('id', driver.id).maybeSingle(),
      ]);
      if (zone.error) throw zone.error;
      if (row.error) throw row.error;
      return {
        zoneName: (zone.data as { name: string } | null)?.name ?? null,
        since: (row.data as { created_at: string } | null)?.created_at ?? null,
      };
    },
    { key: `${driver.id}:${driver.zone_id}` },
  );

  const fullName = profile.data?.full_name?.trim() || 'Repartidor';
  const parts = fullName.split(/\s+/).filter(Boolean);
  const email = session?.user.email ?? null;

  const details: DriverDetails = {
    fullName,
    firstName: parts[0] ?? fullName,
    initials: ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'R',
    phone: profile.data?.phone ?? null,
    username: driverUsernameFromEmail(email),
    email,
    zoneName: extra.data?.zoneName ?? null,
    since: extra.data?.since ?? null,
  };

  return {
    details,
    loading: profile.loading || extra.loading,
    error: profile.error ?? extra.error ?? null,
    reload: () => {
      profile.reload();
      extra.reload();
    },
  };
}
