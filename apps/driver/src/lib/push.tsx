import { useSession } from '@covery/mobile-core/react';
import type { SupabaseClient } from '@supabase/supabase-js';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

/**
 * Notificaciones push del repartidor (Expo Push).
 *
 * Al iniciar sesión (cuenta de repartidor aprobada) se pide permiso, se obtiene
 * el Expo Push Token y se registra con la RPC register_push_token. El backend
 * envía avisos de pedido listo en la zona, pedido asignado y pedido cancelado.
 * Al cerrar sesión, unregisterPush lo da de baja.
 */

/** Canal Android: debe coincidir con ANDROID_CHANNEL_ID de push-dispatch. */
const CHANNEL_ID = 'pedidos';
const TOKEN_KEY = 'covery.push-token';

export type PushStatus =
  | { state: 'checking' }
  | { state: 'enabled' }
  | { state: 'denied' }
  | { state: 'undetermined' }
  /** No se puede usar acá (emulador, Expo Go en Android, sin projectId de EAS). */
  | { state: 'unsupported'; reason: string }
  | { state: 'error'; reason: string };

// Mostrar el aviso aunque la app esté abierta: un pedido listo no puede pasar
// desapercibido.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function projectId(): string | null {
  const fromConfig = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  return fromConfig ?? Constants.easConfig?.projectId ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? null;
}

/** Motivo por el que este entorno no puede recibir push, o null si puede. */
function unsupportedReason(): string | null {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return 'Solo en Android e iOS.';
  if (!Device.isDevice) return 'Las notificaciones push necesitan un teléfono real (no un emulador).';
  if (Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return 'Expo Go en Android no recibe notificaciones push: usá un development build.';
  }
  if (!projectId()) return 'Falta el projectId de EAS (ejecutá "eas init" en apps/driver).';
  return null;
}

async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Pedidos',
    description: 'Pedidos listos para retirar, asignados o cancelados',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 300, 200, 300],
    lightColor: '#4ADE80',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

async function saveToken(supabase: SupabaseClient, token: string) {
  const { error } = await supabase.rpc('register_push_token', {
    p_token: token,
    p_app: 'driver',
    p_platform: Platform.OS,
  });
  if (error) throw error;
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

/**
 * Pide permiso (si `prompt`), obtiene el token y lo registra.
 * Nunca lanza: devuelve el estado resultante.
 */
async function register(supabase: SupabaseClient, prompt: boolean): Promise<PushStatus> {
  const reason = unsupportedReason();
  if (reason) return { state: 'unsupported', reason };
  try {
    await ensureChannel();
    let perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted' && perm.canAskAgain && prompt) {
      perm = await Notifications.requestPermissionsAsync();
    }
    if (perm.status !== 'granted') return { state: perm.status === 'denied' ? 'denied' : 'undetermined' };

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId()! });
    await saveToken(supabase, token);
    return { state: 'enabled' };
  } catch (e) {
    return { state: 'error', reason: e instanceof Error ? e.message : 'No pudimos activar las notificaciones.' };
  }
}

/**
 * Da de baja el token de este dispositivo (al cerrar sesión). Nunca bloquea
 * el cierre de sesión: si la red falla, se sigue igual.
 */
export async function unregisterPush(supabase: SupabaseClient): Promise<void> {
  try {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    if (!token) return;
    await Promise.race([
      supabase.rpc('unregister_push_token', { p_token: token }),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch {
    // El token queda huérfano; el backend lo reasigna si otra cuenta entra en este teléfono.
  }
}

/** Pantalla a abrir según el aviso (data.screen lo pone el backend). */
function hrefFor(data: Record<string, unknown> | undefined): Href | null {
  switch (data?.screen) {
    case 'disponibles':
      return '/disponibles';
    case 'pedido-activo':
      return '/pedido-activo';
    case 'inicio':
      return '/';
    default:
      return null;
  }
}

interface PushContextValue {
  status: PushStatus;
  /** Vuelve a intentar (pidiendo permiso si todavía se puede). */
  enable: () => Promise<void>;
}

const PushContext = createContext<PushContextValue | null>(null);

/** Montarlo dentro de la sesión de un repartidor aprobado. */
export function PushProvider({ children }: { children: ReactNode }) {
  const { supabase, session } = useSession();
  const userId = session?.user.id ?? null;
  const [status, setStatus] = useState<PushStatus>({ state: 'checking' });

  // Al iniciar sesión: pedir permiso y registrar el token.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void register(supabase, true).then((s) => active && setStatus(s));
    return () => {
      active = false;
    };
  }, [supabase, userId]);

  // Expo puede rotar el token: se vuelve a registrar.
  useEffect(() => {
    if (status.state !== 'enabled') return;
    const sub = Notifications.addPushTokenListener(() => {
      void register(supabase, false).then(setStatus);
    });
    return () => sub.remove();
  }, [supabase, status.state]);

  // Tocar un aviso (con la app abierta, en segundo plano o cerrada) abre la pantalla del pedido.
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;
    const href = hrefFor(response.notification.request.content.data as Record<string, unknown> | undefined);
    if (href) router.push(href);
    Notifications.clearLastNotificationResponse();
  }, [response]);

  const enable = useCallback(async () => {
    setStatus({ state: 'checking' });
    setStatus(await register(supabase, true));
  }, [supabase]);

  const value = useMemo(() => ({ status, enable }), [status, enable]);
  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePush(): PushContextValue {
  const ctx = useContext(PushContext);
  if (!ctx) throw new Error('usePush fuera de PushProvider');
  return ctx;
}
