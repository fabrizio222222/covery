import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mediaPath, mediaPathFromPublicUrl, sniffImageType } from './media.ts';

const MERCHANT = '00000000-0000-4000-8000-000000000001';
const FILE = '00000000-0000-4000-8000-0000000000aa';
const SUPABASE = 'https://abc.supabase.co';

test('mediaPath arma rutas limpias por comercio y tipo', () => {
  assert.equal(mediaPath(MERCHANT, 'logo', 'image/png', FILE), `merchants/${MERCHANT}/logo/${FILE}.png`);
  assert.equal(mediaPath(MERCHANT, 'products', 'image/jpeg', FILE), `merchants/${MERCHANT}/products/${FILE}.jpg`);
  assert.match(mediaPath(MERCHANT, 'banners', 'image/webp'), /^merchants\/[0-9a-f-]{36}\/banners\/[0-9a-f-]{36}\.webp$/);
});

test('mediaPath rechaza ids que no son uuid (sin ../ ni barras)', () => {
  assert.throws(() => mediaPath('../otro', 'logo', 'image/png'));
  assert.throws(() => mediaPath(MERCHANT, 'logo', 'image/png', 'a/b'));
});

test('sniffImageType reconoce JPEG, PNG y WebP por sus bytes', () => {
  assert.equal(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  assert.equal(sniffImageType(webp), 'image/webp');
});

test('sniffImageType rechaza SVG, HTML y archivos vacíos', () => {
  assert.equal(sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">')), null);
  assert.equal(sniffImageType(new TextEncoder().encode('<html>')), null);
  assert.equal(sniffImageType(new Uint8Array()), null);
});

test('mediaPathFromPublicUrl solo acepta URLs del bucket media', () => {
  const path = `merchants/${MERCHANT}/logo/${FILE}.png`;
  assert.equal(mediaPathFromPublicUrl(`${SUPABASE}/storage/v1/object/public/media/${path}`, SUPABASE), path);
  assert.equal(mediaPathFromPublicUrl(`${SUPABASE}/storage/v1/object/public/media/${path}?v=1`, `${SUPABASE}/`), path);
  assert.equal(mediaPathFromPublicUrl(`${SUPABASE}/storage/v1/object/public/otro/${path}`, SUPABASE), null);
  assert.equal(mediaPathFromPublicUrl(`https://evil.example/storage/v1/object/public/media/${path}`, SUPABASE), null);
  assert.equal(mediaPathFromPublicUrl(`${SUPABASE}/storage/v1/object/public/media/merchants/../x.png`, SUPABASE), null);
});
