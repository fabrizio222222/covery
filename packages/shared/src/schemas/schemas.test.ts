import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrderInput, toCreateOrderRpcArgs } from './order.ts';
import { assertNoSecretsInPublicEnv } from '../env.ts';

const valid = {
  merchantId: '00000000-0000-4000-8000-000000000001',
  items: [{ productId: '00000000-0000-4000-8000-000000000002', quantity: 2 }],
  delivery: { lat: -41.95, lng: -71.52 },
  visualReference: '  Casa azul  ',
  paymentMethod: 'CASH',
  clientRequestId: '00000000-0000-4000-8000-000000000003',
};

test('createOrderInput acepta un pedido válido y recorta textos', () => {
  const parsed = createOrderInput.parse(valid);
  assert.equal(parsed.visualReference, 'Casa azul');
  assert.equal(toCreateOrderRpcArgs(parsed).p_items[0]?.product_id, valid.items[0]?.productId);
});

test('createOrderInput descarta campos de precio enviados por el cliente', () => {
  const parsed = createOrderInput.parse({ ...valid, total_amount: 0, deliveryFee: 0 });
  assert.ok(!('total_amount' in parsed) && !('deliveryFee' in parsed));
});

test('createOrderInput rechaza entradas inválidas', () => {
  const bad = [
    { ...valid, items: [] },
    { ...valid, items: [{ ...valid.items[0], quantity: 0 }] },
    { ...valid, items: [valid.items[0], valid.items[0]] },
    { ...valid, delivery: { lat: 100, lng: 0 } },
    { ...valid, paymentMethod: 'BITCOIN' },
    { ...valid, merchantId: 'no-es-uuid' },
    { ...valid, visualReference: 'x' },
  ];
  for (const input of bad) assert.equal(createOrderInput.safeParse(input).success, false, JSON.stringify(input));
});

test('assertNoSecretsInPublicEnv detecta claves privilegiadas', () => {
  const payload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
  assert.throws(() => assertNoSecretsInPublicEnv({ X: `h.${payload}.s` }));
  assert.throws(() => assertNoSecretsInPublicEnv({ X: 'sb_secret_abc' }));
  assert.doesNotThrow(() => assertNoSecretsInPublicEnv({ X: 'sb_publishable_abc' }));
});
