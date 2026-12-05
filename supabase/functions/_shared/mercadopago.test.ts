/**
 * Tests de la verificación de firma de webhooks de Mercado Pago.
 *
 * Los vectores se generaron y se VALIDARON con el SDK oficial
 * (mercadopago 3.7.0, WebhookSignatureValidator): si estos tests pasan,
 * nuestra implementación acepta exactamente lo mismo que la oficial.
 * El secreto es ficticio.
 *
 * Ejecutar: deno test supabase/functions/_shared/mercadopago.test.ts
 */
import { verifyWebhookSignature } from './mercadopago.ts';

const secret = 'test-secret-no-real-0123456789';
const dataId = '123456789';
const xRequestId = 'bb56a2f1-6aae-46ac-982e-9dcd3581d08e';
const xSignature = 'ts=1765000000,v1=a05890b81493e2d5d0e2c1f184883d26766609ce89c4dd74d4b4f63cd16aca1c';
const xSignatureNoRequestId = 'ts=1765000000,v1=37cde23115b9d82e6a01128157bf152a498577e19c484c0dd3f4913ce13d720f';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

Deno.test('acepta una firma válida (vector del SDK oficial)', async () => {
  assert(await verifyWebhookSignature({ xSignature, xRequestId, dataId, secret }), 'debería aceptar');
});

Deno.test('acepta una firma sin x-request-id (el par se omite del mensaje)', async () => {
  assert(
    await verifyWebhookSignature({ xSignature: xSignatureNoRequestId, xRequestId: null, dataId, secret }),
    'debería aceptar',
  );
});

Deno.test('tolera espacios y mayúsculas en la cabecera', async () => {
  const header = ` ts=1765000000 , V1=${xSignature.split('v1=')[1]!.toUpperCase()} `;
  assert(await verifyWebhookSignature({ xSignature: header, xRequestId, dataId, secret }), 'debería aceptar');
});

Deno.test('rechaza si cambia el ID del pago', async () => {
  assert(!(await verifyWebhookSignature({ xSignature, xRequestId, dataId: '999999999', secret })), 'debería rechazar');
});

Deno.test('rechaza si cambia el x-request-id', async () => {
  assert(
    !(await verifyWebhookSignature({ xSignature, xRequestId: 'otro-request-id', dataId, secret })),
    'debería rechazar',
  );
});

Deno.test('rechaza con otra clave secreta', async () => {
  assert(
    !(await verifyWebhookSignature({ xSignature, xRequestId, dataId, secret: 'otra-clave-secreta-xxxxxxx' })),
    'debería rechazar',
  );
});

Deno.test('rechaza si cambia el timestamp', async () => {
  const tampered = xSignature.replace('ts=1765000000', 'ts=1765000001');
  assert(!(await verifyWebhookSignature({ xSignature: tampered, xRequestId, dataId, secret })), 'debería rechazar');
});

Deno.test('rechaza cabeceras ausentes o mal formadas', async () => {
  const bad = [
    null,
    '',
    'v1=a05890b81493e2d5d0e2c1f184883d26766609ce89c4dd74d4b4f63cd16aca1c',
    'ts=1765000000',
    'ts=abc,v1=a05890b81493e2d5d0e2c1f184883d26766609ce89c4dd74d4b4f63cd16aca1c',
    'ts=1765000000,v1=zz',
    'basura',
  ];
  for (const header of bad) {
    assert(
      !(await verifyWebhookSignature({ xSignature: header, xRequestId, dataId, secret })),
      `debería rechazar: ${header}`,
    );
  }
});
