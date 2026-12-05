import { test } from 'node:test';
import assert from 'node:assert/strict';
import { friendlyMessage, functionErrorCode } from './errors.ts';

test('functionErrorCode lee el código del cuerpo de la Edge Function', async () => {
  const context = new Response(JSON.stringify({ error: { code: 'ORDER_NOT_PAYABLE', requestId: 'x' } }), { status: 409 });
  assert.equal(await functionErrorCode({ message: 'Edge Function returned a non-2xx status code', context }), 'ORDER_NOT_PAYABLE');
});

test('functionErrorCode no confía en códigos desconocidos', async () => {
  const context = new Response(JSON.stringify({ error: { code: 'DROP TABLE' } }), { status: 400 });
  assert.equal(await functionErrorCode({ context }), 'INTERNAL_ERROR');
});

test('friendlyMessage nunca devuelve el mensaje interno', () => {
  assert.doesNotMatch(friendlyMessage({ message: 'relation "orders" does not exist' }), /relation/);
  assert.match(friendlyMessage({ message: 'Network request failed' }), /conexión/);
  assert.match(friendlyMessage({ message: 'DRIVER_BUSY' }), /pedido en curso/);
});
