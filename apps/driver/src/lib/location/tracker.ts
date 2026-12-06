import type { Fix } from '@covery/mobile-core';

/**
 * Seguimiento de ubicación del repartidor.
 *
 * Las pantallas usan solo esta interfaz. Hoy hay una implementación:
 * PRIMER PLANO (foreground.ts), que funciona en Expo Go y envía posiciones
 * mientras la app está abierta.
 *
 * Para sumar SEGUNDO PLANO más adelante (pantalla bloqueada):
 *   1. Instalar expo-task-manager y crear background.ts que implemente esta
 *      interfaz con Location.startLocationUpdatesAsync + TaskManager.defineTask
 *      (definida a nivel de módulo, fuera de componentes).
 *   2. app.json → plugin expo-location: isAndroidBackgroundLocationEnabled y
 *      isAndroidForegroundServiceEnabled en true, textos de permiso "siempre",
 *      y quitar ACCESS_BACKGROUND_LOCATION de blockedPermissions.
 *   3. Necesita development build (EAS); no funciona en Expo Go.
 *   4. Declarar el uso de ubicación en segundo plano en Google Play y App Store.
 *   5. Cambiar createTracker() para devolver la nueva implementación.
 * El envío al servidor (driver_update_location, con su throttle) no cambia.
 */
export type PermissionResult = 'granted' | 'denied' | 'blocked' | 'services_off';

export interface LocationTracker {
  /** Pide el permiso necesario (con explicación previa en la UI). */
  ensurePermission(): Promise<PermissionResult>;
  /** ¿Ya hay permiso? (sin preguntar) */
  hasPermission(): Promise<boolean>;
  start(onFix: (fix: Fix) => void, onError: () => void): Promise<void>;
  /** Una lectura puntual (para el mapa sin estar conectado). null si no hay permiso o señal. */
  current(): Promise<Fix | null>;
  stop(): void;
}

export { createForegroundTracker as createTracker } from './foreground';
