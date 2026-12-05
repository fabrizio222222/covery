import { gcm } from '@noble/ciphers/aes.js';
import { bytesToHex, bytesToUtf8, hexToBytes, utf8ToBytes } from '@noble/ciphers/utils.js';

/**
 * Almacenamiento cifrado para la sesión de Supabase en el teléfono.
 *
 * - La CLAVE (AES-256) vive en el almacenamiento seguro del sistema
 *   (Keychain en iOS, Keystore en Android) mediante expo-secure-store.
 * - El DATO cifrado (AES-256-GCM, nonce aleatorio por escritura) vive en el
 *   almacenamiento común (AsyncStorage), que no tiene límite de tamaño.
 *
 * Así la sesión nunca queda en texto plano y no chocamos con el límite de
 * tamaño de SecureStore. GCM además detecta datos alterados: si algo no
 * descifra, se borra y el usuario vuelve a iniciar sesión.
 *
 * Las dependencias de plataforma se inyectan: este módulo no importa nada de
 * React Native, así se puede probar con node --test.
 */

export interface SecureKeyStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface PlainStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface EncryptedStorageDeps {
  secure: SecureKeyStore;
  plain: PlainStore;
  /** Bytes aleatorios criptográficamente seguros (expo-crypto getRandomBytes). */
  randomBytes(length: number): Uint8Array;
}

const KEY_PREFIX = 'covery.key.';
const DATA_PREFIX = 'covery.data.';
const FORMAT = 'v1';
const KEY_BYTES = 32;
const NONCE_BYTES = 12;

/** SecureStore solo acepta letras, números, ".", "-" y "_" en las claves. */
export function storageName(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, '_');
}

export function createEncryptedStorage(deps: EncryptedStorageDeps) {
  async function readKey(name: string): Promise<Uint8Array | null> {
    const hex = await deps.secure.getItemAsync(KEY_PREFIX + name);
    if (!hex || !/^[0-9a-f]{64}$/.test(hex)) return null;
    return hexToBytes(hex);
  }

  async function removeItem(key: string): Promise<void> {
    const name = storageName(key);
    await deps.plain.removeItem(DATA_PREFIX + name);
    await deps.secure.deleteItemAsync(KEY_PREFIX + name);
  }

  return {
    async getItem(key: string): Promise<string | null> {
      const name = storageName(key);
      const blob = await deps.plain.getItem(DATA_PREFIX + name);
      if (!blob) return null;

      const aesKey = await readKey(name);
      const parts = blob.split(':');
      try {
        if (!aesKey || parts.length !== 3 || parts[0] !== FORMAT) throw new Error('formato');
        const nonce = hexToBytes(parts[1]!);
        const ciphertext = hexToBytes(parts[2]!);
        // El nombre va como dato asociado: un blob copiado a otra clave no descifra.
        return bytesToUtf8(gcm(aesKey, nonce, utf8ToBytes(name)).decrypt(ciphertext));
      } catch {
        // Dato alterado, clave perdida (p. ej. backup restaurado en otro
        // teléfono) o formato viejo: se descarta y se pide iniciar sesión.
        await removeItem(key);
        return null;
      }
    },

    async setItem(key: string, value: string): Promise<void> {
      const name = storageName(key);
      let aesKey = await readKey(name);
      if (!aesKey) {
        aesKey = deps.randomBytes(KEY_BYTES);
        await deps.secure.setItemAsync(KEY_PREFIX + name, bytesToHex(aesKey));
      }
      const nonce = deps.randomBytes(NONCE_BYTES);
      const ciphertext = gcm(aesKey, nonce, utf8ToBytes(name)).encrypt(utf8ToBytes(value));
      await deps.plain.setItem(DATA_PREFIX + name, `${FORMAT}:${bytesToHex(nonce)}:${bytesToHex(ciphertext)}`);
    },

    removeItem,
  };
}
