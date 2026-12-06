import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cashStatus, monthRange, summarizeWallet, type WalletDelivery } from './wallet.ts';

const utcDay = (iso: string) => iso.slice(0, 10);
const o = (id: string, at: string, fee: number | string, total: number | string, pm: 'CASH' | 'TRANSFER_MP'): WalletDelivery => ({
  id,
  merchant_id: 'm',
  delivery_fee: fee,
  total_amount: total,
  payment_method: pm,
  delivered_at: at,
});

test('totales del mes y desglose por día, sin errores de redondeo', () => {
  const s = summarizeWallet(
    [
      o('1', '2026-12-01T15:00:00Z', 1200.1, 9000.1, 'CASH'),
      o('2', '2026-12-01T18:00:00Z', '1300.2', '5000', 'TRANSFER_MP'),
      o('3', '2026-12-03T12:00:00Z', 800, 4200.55, 'CASH'),
    ],
    [{ settled_at: '2026-12-03T20:00:00Z', amount: '9000.10' }],
    utcDay,
  );
  assert.deepEqual(
    { ...s.totals },
    { deliveries: 3, fees: 3300.3, cashOrders: 2, cashCollected: 13200.65, mpOrders: 1, mpTotal: 5000, settled: 9000.1, settlements: 1 },
  );
  assert.deepEqual(s.days.map((d) => d.key), ['2026-12-03', '2026-12-01']);
  const d1 = s.days[1]!;
  assert.equal(d1.deliveries, 2);
  assert.equal(d1.fees, 2500.3);
  assert.deepEqual(d1.items.map((i) => i.id), ['2', '1']);
  assert.equal(s.days[0]!.settled, 9000.1);
});

test('un día con solo una rendición también aparece', () => {
  const s = summarizeWallet([], [{ settled_at: '2026-12-05T10:00:00Z', amount: 500 }], utcDay);
  assert.equal(s.days.length, 1);
  assert.equal(s.days[0]!.deliveries, 0);
  assert.equal(s.totals.settled, 500);
});

test('mes vacío', () => {
  const s = summarizeWallet([], []);
  assert.equal(s.days.length, 0);
  assert.equal(s.totals.fees, 0);
});

test('rango de mes (diciembre → enero del año siguiente)', () => {
  const { from, to } = monthRange(2026, 11);
  assert.equal(from.getMonth(), 11);
  assert.equal(to.getFullYear(), 2027);
  assert.equal(to.getMonth(), 0);
});

test('efectivo frente al límite', () => {
  assert.deepEqual(cashStatus(12000, 30000), { remaining: 18000, ratio: 0.4, atLimit: false, nearLimit: false });
  assert.equal(cashStatus(25000, 30000).nearLimit, true);
  assert.deepEqual(cashStatus(31000, 30000), { remaining: 0, ratio: 1, atLimit: true, nearLimit: true });
});
