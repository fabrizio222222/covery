import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAuthCallback, signUpInput } from './auth.ts';

test('parseAuthCallback acepta un código válido', () => {
  assert.deepEqual(parseAuthCallback({ code: '6f1d2c3b-aaaa-4bbb-8ccc-1234567890ab' }), {
    kind: 'code',
    code: '6f1d2c3b-aaaa-4bbb-8ccc-1234567890ab',
  });
});

test('parseAuthCallback trata errores y códigos raros como error, sin propagar texto', () => {
  assert.deepEqual(parseAuthCallback({ error: 'access_denied', error_description: '<script>' }), { kind: 'error' });
  assert.deepEqual(parseAuthCallback({ code: 'a b c d e f g h' }), { kind: 'error' });
  assert.deepEqual(parseAuthCallback({ code: "x'; drop table" }), { kind: 'error' });
  assert.deepEqual(parseAuthCallback({}), { kind: 'none' });
});

test('signUpInput exige la misma política de contraseña que Supabase', () => {
  const base = { fullName: 'Ana', email: 'ana@test.local' };
  assert.equal(signUpInput.safeParse({ ...base, password: 'corta1A' }).success, false);
  assert.equal(signUpInput.safeParse({ ...base, password: 'sinmayuscula1' }).success, false);
  assert.equal(signUpInput.safeParse({ ...base, password: 'SinNumeroAca' }).success, false);
  assert.ok(signUpInput.safeParse({ ...base, password: 'Valida12345' }).success);
});

test('usernameSignInInput normaliza el usuario y rechaza formatos inválidos', async () => {
  const { usernameSignInInput } = await import('./auth.ts');
  assert.deepEqual(usernameSignInInput.parse({ username: ' JuanP ', password: 'x' }), { username: 'juanp', password: 'x' });
  assert.equal(usernameSignInInput.safeParse({ username: 'juan perez', password: 'x' }).success, false);
  assert.equal(usernameSignInInput.safeParse({ username: 'juanp', password: '' }).success, false);
});
