import { LOCATION_POLICY } from '@covery/mobile-core';
import * as Location from 'expo-location';
import type { LocationTracker } from './tracker';

/** Ubicación solo con la app abierta (permiso "mientras se usa la app"). */
export function createForegroundTracker(): LocationTracker {
  let subscription: Location.LocationSubscription | null = null;

  return {
    async ensurePermission() {
      if (!(await Location.hasServicesEnabledAsync())) return 'services_off';
      const res = await Location.requestForegroundPermissionsAsync();
      if (res.status === 'granted') return 'granted';
      return res.canAskAgain ? 'denied' : 'blocked';
    },

    async hasPermission() {
      const res = await Location.getForegroundPermissionsAsync();
      return res.status === 'granted';
    },

    async start(onFix, onError) {
      this.stop();
      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: LOCATION_POLICY.minIntervalMs,
          distanceInterval: LOCATION_POLICY.minDistanceM,
        },
        (loc) => onFix({ lat: loc.coords.latitude, lng: loc.coords.longitude, at: loc.timestamp }),
        () => onError(),
      );
    },

    async current() {
      const perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== 'granted') return null;
      try {
        // Rápido: la última conocida si es reciente; si no, una lectura nueva.
        const last = await Location.getLastKnownPositionAsync({ maxAge: 60_000 });
        const loc = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        return { lat: loc.coords.latitude, lng: loc.coords.longitude, at: loc.timestamp };
      } catch {
        return null;
      }
    },

    stop() {
      subscription?.remove();
      subscription = null;
    },
  };
}
