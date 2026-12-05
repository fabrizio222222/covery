import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ERROR_MESSAGES, toErrorCode } from './error-codes.ts';

const migrationsDir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));

test('todo código usado en private.fail() de las migraciones está en el catálogo', () => {
  const used = new Set<string>();
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'))) {
    const sql = readFileSync(join(migrationsDir, file), 'utf8');
    for (const m of sql.matchAll(/private\.fail\('([A-Z_]+)'/g)) used.add(m[1]!);
  }
  assert.ok(used.size > 0, 'no se encontraron códigos en las migraciones');
  const missing = [...used].filter((c) => !(c in ERROR_MESSAGES));
  assert.deepEqual(missing, []);
});

test('todo código de las Edge Functions está en el catálogo', () => {
  const file = fileURLToPath(new URL('../../../supabase/functions/_shared/errors.ts', import.meta.url));
  const union = /export type ErrorCode =([^;]+);/.exec(readFileSync(file, 'utf8'))?.[1] ?? '';
  const codes = [...union.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]!);
  assert.ok(codes.length > 0, 'no se encontró el tipo ErrorCode');
  assert.deepEqual(codes.filter((c) => !(c in ERROR_MESSAGES)), []);
});

test('errores desconocidos nunca exponen el mensaje original', () => {
  assert.equal(toErrorCode({ message: 'relation "orders" violates constraint ...' }), 'INTERNAL_ERROR');
  assert.equal(toErrorCode(new Error('boom')), 'INTERNAL_ERROR');
  assert.equal(toErrorCode(null), 'INTERNAL_ERROR');
});

test('reconoce códigos de la base y de las Edge Functions', () => {
  assert.equal(toErrorCode({ message: 'OUT_OF_COVERAGE', code: 'P0001' }), 'OUT_OF_COVERAGE');
  assert.equal(toErrorCode({ error: { code: 'RATE_LIMITED' } }), 'RATE_LIMITED');
  assert.equal(toErrorCode({ message: 'permission denied for table orders', code: '42501' }), 'FORBIDDEN');
});
