import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceMeters, mapsUrl, shouldSendLocation } from './location.ts';

const p = (lat: number, lng: number, at: number) => ({ lat, lng, at });

test('distanceMeters: ~111 m por milésima de grado de latitud', () => {
  const d = distanceMeters({ lat: -41.96, lng: -71.53 }, { lat: -41.961, lng: -71.53 });
  assert.ok(Math.abs(d - 111.2) < 1, String(d));
});

test('shouldSendLocation: primero siempre, nunca antes de 10 s', () => {
  assert.ok(shouldSendLocation(null, p(-41.96, -71.53, 0)));
  assert.equal(shouldSendLocation(p(-41.96, -71.53, 0), p(-41.97, -71.53, 5_000)), false);
});

test('shouldSendLocation: envía si se movió 25 m o pasó el minuto', () => {
  const last = p(-41.96, -71.53, 0);
  assert.ok(shouldSendLocation(last, p(-41.9603, -71.53, 11_000)), 'se movió ~33 m');
  assert.equal(shouldSendLocation(last, p(-41.96001, -71.53, 11_000)), false, 'quieto');
  assert.ok(shouldSendLocation(last, p(-41.96001, -71.53, 61_000)), 'latido');
});

test('shouldSendLocation descarta posiciones inválidas', () => {
  assert.equal(shouldSendLocation(null, p(Number.NaN, -71.53, 0)), false);
});

test('mapsUrl arma un link sin API key', () => {
  assert.equal(mapsUrl(-41.96, -71.53), 'https://www.google.com/maps/search/?api=1&query=-41.960000,-71.530000');
});
