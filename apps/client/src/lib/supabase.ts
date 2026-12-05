import AsyncStorage from '@react-native-async-storage/async-storage';
import { createEncryptedStorage, createMobileSupabase, readPublicEnv } from '@covery/mobile-core';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

// Acceso literal a process.env.EXPO_PUBLIC_*: así Expo las incluye en el bundle.
const env = readPublicEnv({
  SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
});

// La clave de cifrado de la sesión: solo con el teléfono desbloqueado y sin
// migrar a otro dispositivo por backup.
const secureOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const supabase = createMobileSupabase(
  env,
  createEncryptedStorage({
    secure: {
      getItemAsync: (k) => SecureStore.getItemAsync(k, secureOptions),
      setItemAsync: (k, v) => SecureStore.setItemAsync(k, v, secureOptions),
      deleteItemAsync: (k) => SecureStore.deleteItemAsync(k, secureOptions),
    },
    plain: AsyncStorage,
    randomBytes: getRandomBytes,
  }),
);
