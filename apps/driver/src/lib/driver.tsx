import { friendlyMessage, shouldSendLocation, type Fix } from '@covery/mobile-core';
import { useSession } from '@covery/mobile-core/react';
import { toErrorCode, type ApprovalStatus, type VehicleType } from '@covery/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createTracker, type PermissionResult } from './location/tracker';

export interface DriverRow {
  id: string;
  zone_id: string;
  vehicle_type: VehicleType;
  status: ApprovalStatus;
  is_online: boolean;
  cash_on_hand: number;
  cash_limit: number;
}

interface DriverContextValue {
  driver: DriverRow;
  online: boolean;
  /** Último problema con la ubicación, para mostrar en Inicio. */
  locationProblem: string | null;
  /** Última posición del GPS (para el mapa en vivo). null si todavía no hay. */
  position: Fix | null;
  /** Cuándo se envió por última vez la ubicación a COVERY (epoch ms). */
  lastSentAt: number | null;
  /** Pide una lectura puntual del GPS (p. ej. al abrir el mapa desconectado). */
  refreshPosition(): Promise<void>;
  setOnline(value: boolean): Promise<string | null>;
  reload(): void;
}

const DriverContext = createContext<DriverContextValue | null>(null);

const PERMISSION_MESSAGE: Record<Exclude<PermissionResult, 'granted'>, string> = {
  denied: 'Para conectarte necesitamos tu ubicación mientras usás la app.',
  blocked: 'La ubicación está bloqueada para COVERY Repartidor. Habilitala en Ajustes del teléfono.',
  services_off: 'Activá la ubicación del teléfono para conectarte.',
};

/**
 * Estado del repartidor aprobado: conexión y envío de ubicación.
 * La ubicación se envía solo mientras está conectado; al desconectarse,
 * cerrar sesión o desmontar la app se detiene el seguimiento.
 */
export function DriverProvider({
  initial,
  reload,
  children,
}: {
  initial: DriverRow;
  reload: () => void;
  children: ReactNode;
}) {
  const { supabase } = useSession();
  const tracker = useMemo(() => createTracker(), []);
  const [online, setOnlineState] = useState(initial.is_online);
  const [locationProblem, setLocationProblem] = useState<string | null>(null);
  const lastSent = useRef<Fix | null>(null);
  const [position, setPosition] = useState<Fix | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);

  const stopTracking = useCallback(() => {
    tracker.stop();
    lastSent.current = null;
  }, [tracker]);

  const startTracking = useCallback(async () => {
    await tracker.start(
      (fix) => {
        // El mapa muestra cada lectura; al backend va solo lo que pasa el filtro.
        setPosition(fix);
        if (!shouldSendLocation(lastSent.current, fix)) return;
        lastSent.current = fix;
        void supabase.rpc('driver_update_location', { p_lat: fix.lat, p_lng: fix.lng }).then(({ error }) => {
          if (!error) {
            setLastSentAt(Date.now());
            return setLocationProblem(null);
          }
          const code = toErrorCode(error);
          if (code === 'DRIVER_NOT_APPROVED' || code === 'FORBIDDEN') {
            stopTracking();
            setOnlineState(false);
          }
          setLocationProblem('No pudimos enviar tu ubicación. Revisá tu conexión.');
        });
      },
      () => setLocationProblem('Perdimos la señal de GPS.'),
    );
  }, [supabase, tracker, stopTracking]);

  // Si la base dice que está conectado (p. ej. la app se reinició), retomar
  // el seguimiento si hay permiso; si no, desconectarlo para no figurar
  // disponible con una ubicación vieja.
  useEffect(() => {
    let active = true;
    if (initial.is_online) {
      void tracker.hasPermission().then(async (granted) => {
        if (!active) return;
        if (granted) await startTracking();
        else {
          await supabase.rpc('driver_set_online', { p_online: false });
          setOnlineState(false);
        }
      });
    }
    return () => {
      active = false;
      stopTracking();
    };
    // Solo al montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setOnline = useCallback(
    async (value: boolean): Promise<string | null> => {
      if (value) {
        const permission = await tracker.ensurePermission();
        if (permission !== 'granted') return PERMISSION_MESSAGE[permission];
        const { error } = await supabase.rpc('driver_set_online', { p_online: true });
        if (error) return friendlyMessage(error);
        setOnlineState(true);
        await startTracking();
      } else {
        stopTracking();
        const { error } = await supabase.rpc('driver_set_online', { p_online: false });
        setOnlineState(false);
        if (error) return friendlyMessage(error);
      }
      setLocationProblem(null);
      reload();
      return null;
    },
    [supabase, tracker, startTracking, stopTracking, reload],
  );

  const refreshPosition = useCallback(async () => {
    const fix = await tracker.current();
    if (fix) setPosition(fix);
  }, [tracker]);

  return (
    <DriverContext.Provider
      value={{ driver: initial, online, locationProblem, position, lastSentAt, refreshPosition, setOnline, reload }}
    >
      {children}
    </DriverContext.Provider>
  );
}

export function useDriver(): DriverContextValue {
  const ctx = useContext(DriverContext);
  if (!ctx) throw new Error('useDriver fuera de DriverProvider');
  return ctx;
}
