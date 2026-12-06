import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DRIVER_LOGIN_DOMAIN, DRIVER_USERNAME_PATTERN, driverLoginEmail, driverUsername, driverUsernameFromEmail } from './driver-login.ts';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

test('normaliza y valida el usuario', () => {
  assert.equal(driverUsername.parse('  JuanP '), 'juanp');
  assert.equal(driverUsername.parse('maria.g_2'), 'maria.g_2');
  for (const bad of ['ab', '.juan', 'juan perez', 'juan@x', 'ñandú', 'a'.repeat(31)]) {
    assert.equal(driverUsername.safeParse(bad).success, false, bad);
  }
});

test('usuario ↔ email interno', () => {
  assert.equal(driverLoginEmail('juanp'), 'juanp@repartidores.covery.app');
  assert.equal(driverUsernameFromEmail('JuanP@Repartidores.Covery.App'), 'juanp');
  assert.equal(driverUsernameFromEmail('juan@gmail.com'), null);
});

test('la migración y la Edge Function usan el mismo dominio y la misma regla', () => {
  const sql = read('../../../supabase/migrations/20261210000001_driver_usernames.sql');
  const fn = read('../../../supabase/functions/admin-create-driver/index.ts');
  assert.ok(sql.includes(`'%@${DRIVER_LOGIN_DOMAIN}'`));
  assert.ok(sql.includes(`'@${DRIVER_LOGIN_DOMAIN}'`));
  assert.ok(sql.includes(`'${DRIVER_USERNAME_PATTERN.source}'`));
  assert.ok(fn.includes(`'${DRIVER_LOGIN_DOMAIN}'`));
  assert.ok(fn.includes(`/${DRIVER_USERNAME_PATTERN.source}/`));
});

test('createDriverLoginInput aplica la política de contraseña de Supabase', async () => {
  const { createDriverLoginInput } = await import('./driver-login.ts');
  const base = { username: 'JuanP', fullName: 'Juan Pérez', zoneId: '8f8b2b1e-6a59-4c2b-9a3e-2f0f9a7d1c11', vehicleType: 'MOTO' };
  assert.equal(createDriverLoginInput.parse({ ...base, password: 'Inicial12345' }).username, 'juanp');
  for (const pw of ['corta1A', 'sinmayuscula12', 'SINMINUSCULA12', 'SinNumerosAca']) {
    assert.equal(createDriverLoginInput.safeParse({ ...base, password: pw }).success, false, pw);
  }
  assert.equal(createDriverLoginInput.safeParse({ ...base, password: 'Inicial12345', vehicleType: 'CAMION' }).success, false);
});
