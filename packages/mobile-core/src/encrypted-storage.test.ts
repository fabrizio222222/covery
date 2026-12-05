import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createEncryptedStorage, type PlainStore, type SecureKeyStore } from './encrypted-storage.ts';

function fakeStores() {
  const secure = new Map<string, string>();
  const plain = new Map<string, string>();
  const secureStore: SecureKeyStore = {
    getItemAsync: async (k) => secure.get(k) ?? null,
    setItemAsync: async (k, v) => void secure.set(k, v),
    deleteItemAsync: async (k) => void secure.delete(k),
  };
  const plainStore: PlainStore = {
    getItem: async (k) => plain.get(k) ?? null,
    setItem: async (k, v) => void plain.set(k, v),
    removeItem: async (k) => void plain.delete(k),
  };
  const storage = createEncryptedStorage({
    secure: secureStore,
    plain: plainStore,
    randomBytes: (n) => new Uint8Array(randomBytes(n)),
  });
  return { secure, plain, storage };
}

const SESSION = JSON.stringify({ access_token: 'token-de-prueba', refresh_token: 'refresh-de-prueba' });
const KEY = 'sb-proyecto-auth-token';

test('guarda y recupera la sesión', async () => {
  const { storage } = fakeStores();
  await storage.setItem(KEY, SESSION);
  assert.equal(await storage.getItem(KEY), SESSION);
});

test('la sesión nunca queda en texto plano y la clave no está junto al dato', async () => {
  const { storage, plain, secure } = fakeStores();
  await storage.setItem(KEY, SESSION);
  const stored = [...plain.values()].join('');
  assert.ok(!stored.includes('token-de-prueba'));
  assert.ok(!stored.includes([...secure.values()][0]!));
  assert.equal(secure.size, 1, 'una sola clave en el almacenamiento seguro');
});

test('cada escritura usa un nonce distinto', async () => {
  const { storage, plain } = fakeStores();
  await storage.setItem(KEY, SESSION);
  const first = [...plain.values()][0];
  await storage.setItem(KEY, SESSION);
  assert.notEqual([...plain.values()][0], first);
});

test('un dato alterado no descifra: se borra y devuelve null', async () => {
  const { storage, plain, secure } = fakeStores();
  await storage.setItem(KEY, SESSION);
  const [dataKey, blob] = [...plain.entries()][0]!;
  const flipped = blob.slice(0, -1) + (blob.endsWith('0') ? '1' : '0');
  plain.set(dataKey, flipped);
  assert.equal(await storage.getItem(KEY), null);
  assert.equal(plain.size, 0);
  assert.equal(secure.size, 0);
});

test('sin la clave (backup restaurado en otro teléfono) devuelve null', async () => {
  const { storage, secure } = fakeStores();
  await storage.setItem(KEY, SESSION);
  secure.clear();
  assert.equal(await storage.getItem(KEY), null);
});

test('un dato copiado a otra clave no descifra', async () => {
  const { storage, plain, secure } = fakeStores();
  await storage.setItem('a', 'valor-a');
  await storage.setItem('b', 'valor-b');
  plain.set('covery.data.b', plain.get('covery.data.a')!);
  secure.set('covery.key.b', secure.get('covery.key.a')!);
  assert.equal(await storage.getItem('b'), null);
});

test('removeItem borra el dato y la clave', async () => {
  const { storage, plain, secure } = fakeStores();
  await storage.setItem(KEY, SESSION);
  await storage.removeItem(KEY);
  assert.equal(plain.size + secure.size, 0);
  assert.equal(await storage.getItem(KEY), null);
});
