import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDeliveryReference } from './delivery-reference.ts';

test('separa todos los campos que arma el checkout', () => {
  const r = parseDeliveryReference(
    'Departamento: Av. San Martín 1234, Barrio Centro · Edificio Torre Lago · Depto/piso 3° B · Código de acceso 4589 · Notas: timbre roto',
  );
  assert.equal(r.structured, true);
  assert.equal(r.type, 'Departamento');
  assert.equal(r.street, 'Av. San Martín 1234');
  assert.equal(r.neighborhood, 'Barrio Centro');
  assert.equal(r.building, 'Torre Lago');
  assert.equal(r.unit, '3° B');
  assert.equal(r.accessCode, '4589');
  assert.equal(r.notes, 'timbre roto');
});

test('campos opcionales ausentes quedan en null', () => {
  const r = parseDeliveryReference('Casa: Perito Moreno 50');
  assert.equal(r.structured, true);
  assert.equal(r.type, 'Casa');
  assert.equal(r.street, 'Perito Moreno 50');
  assert.equal(r.neighborhood, null);
  assert.equal(r.building, null);
  assert.equal(r.unit, null);
  assert.equal(r.accessCode, null);
  assert.equal(r.notes, null);
});

test('las notas pueden contener el separador', () => {
  const r = parseDeliveryReference('Casa: Calle 1, Usina · Notas: portón verde · perro suelto');
  assert.equal(r.notes, 'portón verde · perro suelto');
});

test('una referencia libre (pedido viejo) se devuelve sin estructura', () => {
  const r = parseDeliveryReference('casa azul con portón verde, al lado del almacén');
  assert.equal(r.structured, false);
  assert.equal(r.raw, 'casa azul con portón verde, al lado del almacén');
  assert.equal(r.street, null);
});
