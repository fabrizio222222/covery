import { assertEquals } from 'jsr:@std/assert@1';
import { chunk, collectResults, safeEqual, toExpoMessage, type OutboxMessage } from './expo-push.ts';

const msg = (id: number, token: string): OutboxMessage => ({
  outbox_id: id,
  token,
  title: 't',
  body: 'b',
  data: { type: 'order_available' },
});

Deno.test('toExpoMessage usa el canal de pedidos y prioridad alta', () => {
  const m = toExpoMessage(msg(1, 'ExponentPushToken[abc]'));
  assertEquals(m.channelId, 'pedidos');
  assertEquals(m.priority, 'high');
  assertEquals(m.to, 'ExponentPushToken[abc]');
});

Deno.test('chunk respeta el tamaño de lote', () => {
  assertEquals(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

Deno.test('collectResults: un dispositivo ok alcanza; DeviceNotRegistered se borra', () => {
  const batch = [msg(1, 'A'), msg(1, 'B'), msg(2, 'C'), msg(3, 'D')];
  const r = collectResults(batch, [
    { status: 'error', details: { error: 'DeviceNotRegistered' } },
    { status: 'ok', id: 'x' },
    { status: 'error', details: { error: 'MessageRateExceeded' } },
    undefined,
  ]);
  assertEquals(r.sent, [1]);
  assertEquals(r.errors, { '2': 'MessageRateExceeded', '3': 'MissingTicket' });
  assertEquals(r.invalidTokens, ['A']);
});

Deno.test('safeEqual', () => {
  assertEquals(safeEqual('abc', 'abc'), true);
  assertEquals(safeEqual('abc', 'abd'), false);
  assertEquals(safeEqual('abc', 'abcd'), false);
});
