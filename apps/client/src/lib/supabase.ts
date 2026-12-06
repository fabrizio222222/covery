import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  createEncryptedStorage,
  createMobileSupabase,
  readPublicEnv,
} from '@covery/mobile-core';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

const env = readPublicEnv({
  SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
});

const webMemoryStore = new Map<string, string>();

const webStorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
    } catch {}
    return webMemoryStore.get(key) ?? null;
  },
  async setItem(key: string, value: string): Promise<void> {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
    } catch {}
    webMemoryStore.set(key, value);
  },
  async removeItem(key: string): Promise<void> {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
        return;
      }
    } catch {}
    webMemoryStore.delete(key);
  },
};

const isWeb = Platform.OS === 'web';

const secureOptions = isWeb
  ? undefined
  : { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const secureAdapter = isWeb
  ? {
      getItemAsync: (k: string) => webStorageAdapter.getItem(k),
      setItemAsync: (k: string, v: string) => webStorageAdapter.setItem(k, v),
      deleteItemAsync: (k: string) => webStorageAdapter.removeItem(k),
    }
  : {
      getItemAsync: (k: string) => SecureStore.getItemAsync(k, secureOptions),
      setItemAsync: (k: string, v: string) => SecureStore.setItemAsync(k, v, secureOptions),
      deleteItemAsync: (k: string) => SecureStore.deleteItemAsync(k, secureOptions),
    };

const plainAdapter = isWeb ? webStorageAdapter : AsyncStorage;

export const supabase = createMobileSupabase(
  env,
  createEncryptedStorage({
    secure: secureAdapter,
    plain: plainAdapter,
    randomBytes: getRandomBytes,
  }),
);
