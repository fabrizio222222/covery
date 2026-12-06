import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitBounds, fromWorldPixel, toWorldPixel } from './map-geometry.ts';

const BOLSON = { lat: -41.964, lng: -71.533 };
const PUELO = { lat: -42.088, lng: -71.606 };

test('ida y vuelta grados ↔ píxeles', () => {
  for (const z of [3, 12, 17]) {
    const p = toWorldPixel(BOLSON, z);
    const back = fromWorldPixel(p.x, p.y, z);
    assert.ok(Math.abs(back.lat - BOLSON.lat) < 1e-9);
    assert.ok(Math.abs(back.lng - BOLSON.lng) < 1e-9);
  }
});

test('fitBounds deja todos los puntos dentro de la vista', () => {
  const w = 360;
  const h = 260;
  const fit = fitBounds([BOLSON, PUELO], w, h, { padding: 40 });
  assert.ok(fit);
  const c = toWorldPixel(fit.center, fit.zoom);
  for (const p of [BOLSON, PUELO]) {
    const q = toWorldPixel(p, fit.zoom);
    assert.ok(Math.abs(q.x - c.x) <= w / 2 - 40, 'x dentro');
    assert.ok(Math.abs(q.y - c.y) <= h / 2 - 40, 'y dentro');
  }
  // Con un zoom más no entrarían: es el máximo posible.
  const z1 = fit.zoom + 1;
  const a = toWorldPixel(BOLSON, z1);
  const b = toWorldPixel(PUELO, z1);
  assert.ok(Math.abs(a.x - b.x) > w - 80 || Math.abs(a.y - b.y) > h - 80);
});

test('un solo punto o ninguno', () => {
  assert.deepEqual(fitBounds([BOLSON], 300, 200), { center: BOLSON, zoom: 16 });
  assert.equal(fitBounds([], 300, 200), null);
  assert.equal(fitBounds([{ lat: Number.NaN, lng: 0 }], 300, 200), null);
});
