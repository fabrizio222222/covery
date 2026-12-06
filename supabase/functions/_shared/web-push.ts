/**
 * Web Push sin dependencias (solo WebCrypto, igual en Deno y en Node):
 *  - cifrado del mensaje: RFC 8291 (Message Encryption for Web Push, aes128gcm);
 *  - autenticación del servidor: RFC 8292 (VAPID, JWT ES256).
 *
 * Solo se envía a servicios de push conocidos (misma lista que la base).
 */

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Copia a un ArrayBuffer propio (WebCrypto no acepta vistas de SharedArrayBuffer). */
const buf = (u: Uint8Array): ArrayBuffer => u.slice().buffer as ArrayBuffer;

/** Servicios de push permitidos (Chrome/Edge/Android, Firefox, Windows, Safari). */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9.-]+\.push\.apple\.com$/,
];

export function isAllowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && u.port === '' && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', buf(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: buf(salt), info: buf(info) },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/**
 * Cifra `payload` para una suscripción (RFC 8291 §3–4, un solo registro).
 * Devuelve el cuerpo listo para enviar con Content-Encoding: aes128gcm.
 */
export async function encryptPayload(
  payload: Uint8Array,
  subscription: { p256dh: string; auth: string },
  opts: { salt?: Uint8Array; serverKeys?: CryptoKeyPair } = {},
): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(subscription.p256dh);
  const authSecret = b64urlDecode(subscription.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length < 16) {
    throw new Error('INVALID_SUBSCRIPTION_KEYS');
  }

  const asKeys =
    opts.serverKeys ??
    ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', buf(uaPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeys.privateKey, 256),
  );

  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info\0" || ua_public || as_public, 32)
  const ikm = await hkdf(authSecret, ecdhSecret, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  // Un único registro: datos + delimitador 0x02 (último registro).
  const plain = concat(payload, new Uint8Array([2]));
  const rs = 4096;
  if (plain.length + 16 > rs) throw new Error('PAYLOAD_TOO_LARGE');
  const key = await crypto.subtle.importKey('raw', buf(cek), 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(nonce) }, key, buf(plain)));

  // Encabezado: salt(16) || rs(uint32 BE) || idlen(1) || keyid(as_public)
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, rs);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

export interface VapidKeys {
  /** Clave pública P-256 sin comprimir (65 bytes), base64url. */
  publicKey: string;
  /** Escalar privado `d` (32 bytes), base64url. */
  privateKey: string;
  /** Contacto del remitente: mailto: o https:. */
  subject: string;
}

async function importVapidKey(keys: VapidKeys): Promise<CryptoKey> {
  const pub = b64urlDecode(keys.publicKey);
  const d = b64urlDecode(keys.privateKey);
  if (pub.length !== 65 || pub[0] !== 4 || d.length !== 32) throw new Error('INVALID_VAPID_KEYS');
  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: b64urlEncode(pub.slice(1, 33)),
      y: b64urlEncode(pub.slice(33, 65)),
      d: b64urlEncode(d),
      ext: false,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
}

/** Encabezado Authorization VAPID (RFC 8292) para el origen del endpoint. */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, nowSec = Math.floor(Date.now() / 1000)) {
  const aud = new URL(endpoint).origin;
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64urlEncode(enc.encode(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: keys.subject })));
  const unsigned = `${header}.${claims}`;
  const key = await importVapidKey(keys);
  // WebCrypto devuelve la firma ECDSA como r||s (64 bytes): el formato de JOSE.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, buf(enc.encode(unsigned))));
  return `vapid t=${unsigned}.${b64urlEncode(sig)}, k=${keys.publicKey}`;
}

export interface WebPushMessage {
  endpoint: string;
  p256dh: string;
  auth: string;
  /** JSON que recibe el Service Worker del panel. */
  payload: Record<string, unknown>;
  /** Segundos que el servicio guarda el aviso si el navegador está apagado. */
  ttl?: number;
}

export type WebPushOutcome = { ok: true } | { ok: false; gone: boolean; error: string };

/** Envía un aviso. Nunca lanza: devuelve el resultado. */
export async function sendWebPush(msg: WebPushMessage, keys: VapidKeys): Promise<WebPushOutcome> {
  if (!isAllowedEndpoint(msg.endpoint)) return { ok: false, gone: true, error: 'ENDPOINT_NOT_ALLOWED' };
  try {
    const body = await encryptPayload(enc.encode(JSON.stringify(msg.payload)), msg);
    const res = await fetch(msg.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapidAuthorization(msg.endpoint, keys),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(msg.ttl ?? 600),
        Urgency: 'high',
      },
      body: buf(body),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 201 || res.status === 202 || res.status === 200) return { ok: true };
    // 404/410: la suscripción ya no existe (el usuario la revocó o expiró).
    return { ok: false, gone: res.status === 404 || res.status === 410, error: `HTTP_${res.status}` };
  } catch (e) {
    const code = e instanceof Error && /^[A-Z_]+$/.test(e.message) ? e.message : 'NetworkError';
    return { ok: false, gone: code === 'INVALID_SUBSCRIPTION_KEYS', error: code };
  }
}
