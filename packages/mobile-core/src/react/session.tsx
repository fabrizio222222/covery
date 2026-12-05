import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { Role } from '@covery/shared';
import type { MobileSupabase } from '../supabase.ts';

interface SessionState {
  supabase: MobileSupabase;
  session: Session | null;
  loading: boolean;
}

const SessionContext = createContext<SessionState | null>(null);

/**
 * Mantiene la sesión y la renueva SOLO con la app en primer plano (en segundo
 * plano el sistema puede congelar los timers y la renovación fallaría).
 */
export function SessionProvider({ supabase, children }: { supabase: MobileSupabase; children: ReactNode }) {
  const [state, setState] = useState<{ session: Session | null; loading: boolean }>({ session: null, loading: true });

  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => active && setState({ session: data.session, loading: false }))
      .catch(() => active && setState({ session: null, loading: false }));

    const { data: auth } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setState({ session, loading: false });
    });

    if (AppState.currentState === 'active') void supabase.auth.startAutoRefresh();
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') void supabase.auth.startAutoRefresh();
      else void supabase.auth.stopAutoRefresh();
    });

    return () => {
      active = false;
      auth.subscription.unsubscribe();
      appState.remove();
      void supabase.auth.stopAutoRefresh();
    };
  }, [supabase]);

  return <SessionContext.Provider value={{ supabase, ...state }}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession fuera de SessionProvider');
  return ctx;
}

export interface Profile {
  id: string;
  full_name: string;
  phone: string | null;
  role: Role;
  status: 'active' | 'suspended';
}

/**
 * Perfil del usuario según la BASE (RLS: solo el propio). El rol que decide
 * qué ve la app sale de acá, nunca de datos editables por el usuario
 * (user_metadata) ni de un valor guardado en el teléfono.
 */
export function useProfile() {
  const { supabase, session } = useSession();
  const userId = session?.user.id ?? null;
  return useRemoteData<Profile | null>(
    async () => {
      if (!userId) return null;
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, phone, role, status')
        .eq('id', userId)
        .maybeSingle();
      if (error) throw error;
      return data as Profile | null;
    },
    { key: userId },
  );
}

/**
 * Carga datos remotos y, si se indica, los refresca cada `intervalMs`
 * mientras `enabled` sea true y la app esté en primer plano.
 */
export function useRemoteData<T>(
  load: () => Promise<T>,
  options: { key?: unknown; intervalMs?: number; enabled?: boolean } = {},
) {
  const { key, intervalMs, enabled = true } = options;
  const [state, setState] = useState<{ data: T | undefined; error: unknown; loading: boolean }>({
    data: undefined,
    error: null,
    loading: true,
  });
  const [tick, setTick] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const run = () =>
      load().then(
        (data) => active && setState({ data, error: null, loading: false }),
        (error: unknown) => active && setState((s) => ({ ...s, error, loading: false })),
      );
    void run();
    const timer = intervalMs && foreground ? setInterval(run, intervalMs) : undefined;
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
    // `load` cambia en cada render; se recarga por key, tick, enabled y foreground.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick, enabled, intervalMs, foreground]);

  return { ...state, reload: () => setTick((t) => t + 1) };
}
