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

    stop() {
      subscription?.remove();
      subscription = null;
    },
  };
}
