import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundaryToText, createZoneInput, parseBoundaryText, toGeoJsonPolygon } from './zone.ts';

const square = '-41.90, -71.60\n-41.90, -71.47\n-42.02, -71.47\n-42.02, -71.60';

test('parseBoundaryText lee "lat, lng" por línea', () => {
  const points = parseBoundaryText(square);
  assert.equal(points?.length, 4);
  assert.deepEqual(points?.[0], { lat: -41.9, lng: -71.6 });
});

test('parseBoundaryText lee GeoJSON (Polygon y Feature) y quita el punto de cierre', () => {
  const polygon = toGeoJsonPolygon(parseBoundaryText(square)!);
  assert.equal(parseBoundaryText(JSON.stringify(polygon))?.length, 4);
  assert.equal(parseBoundaryText(JSON.stringify({ type: 'Feature', geometry: polygon }))?.length, 4);
});

test('parseBoundaryText rechaza texto inválido', () => {
  assert.equal(parseBoundaryText('hola'), null);
  assert.equal(parseBoundaryText('-41.9, -71.6, 3'), null);
  assert.equal(parseBoundaryText('{"type":"Point","coordinates":[0,0]}'), null);
  assert.equal(parseBoundaryText('{roto'), null);
});

test('toGeoJsonPolygon cierra el anillo en orden [lng, lat]', () => {
  const g = toGeoJsonPolygon(parseBoundaryText(square)!);
  assert.deepEqual(g.coordinates[0]?.[0], [-71.6, -41.9]);
  assert.deepEqual(g.coordinates[0]?.[0], g.coordinates[0]?.at(-1));
});

test('boundaryToText y parseBoundaryText son inversos', () => {
  const points = parseBoundaryText(square)!;
  assert.deepEqual(parseBoundaryText(boundaryToText(toGeoJsonPolygon(points))), points);
});

test('createZoneInput detecta coordenadas invertidas y códigos inválidos', () => {
  const base = {
    code: 'NODO_X', name: 'Zona X', province: 'Chubut',
    localBaseFee: 1, localPerKmFee: 1, interurbanBaseFee: 1, interurbanPerKmFee: 1, interurbanMinOrder: 1,
  };
  assert.ok(createZoneInput.safeParse({ ...base, boundary: parseBoundaryText(square) }).success);
  const swapped = parseBoundaryText(square)!.map((p) => ({ lat: p.lng, lng: p.lat }));
  assert.equal(createZoneInput.safeParse({ ...base, boundary: swapped }).success, false);
  assert.equal(createZoneInput.safeParse({ ...base, code: 'nodo x', boundary: parseBoundaryText(square) }).success, false);
});
