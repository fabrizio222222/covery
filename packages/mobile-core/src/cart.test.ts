import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_CART, MAX_QUANTITY, cartItemCount, cartItems, cartReducer, cartSubtotal } from './cart.ts';

const M1 = { merchantId: 'm1', merchantName: 'Comercio 1' };
const empanada = { id: 'p1', name: 'Empanada', price: 1500 };
const pizza = { id: 'p2', name: 'Pizza', price: 9000.5 };

test('agrega productos y suma cantidades', () => {
  let cart = cartReducer(EMPTY_CART, { type: 'add', ...M1, product: empanada });
  cart = cartReducer(cart, { type: 'add', ...M1, product: empanada });
  cart = cartReducer(cart, { type: 'add', ...M1, product: pizza });
  assert.equal(cartItemCount(cart), 3);
  assert.equal(cartSubtotal(cart), 12000.5);
  assert.deepEqual(cartItems(cart), [
    { productId: 'p1', quantity: 2 },
    { productId: 'p2', quantity: 1 },
  ]);
});

test('agregar de otro comercio reemplaza el carrito', () => {
  let cart = cartReducer(EMPTY_CART, { type: 'add', ...M1, product: empanada });
  cart = cartReducer(cart, { type: 'add', merchantId: 'm2', merchantName: 'Comercio 2', product: pizza });
  assert.equal(cart.merchantId, 'm2');
  assert.deepEqual(cartItems(cart), [{ productId: 'p2', quantity: 1 }]);
});

test('decrementar hasta cero quita la línea y vacía el carrito', () => {
  let cart = cartReducer(EMPTY_CART, { type: 'add', ...M1, product: empanada });
  cart = cartReducer(cart, { type: 'decrement', productId: 'p1' });
  assert.deepEqual(cart, EMPTY_CART);
});

test('respeta el máximo por producto (igual que la base)', () => {
  let cart = EMPTY_CART;
  for (let i = 0; i < MAX_QUANTITY + 5; i++) cart = cartReducer(cart, { type: 'add', ...M1, product: empanada });
  assert.equal(cartItemCount(cart), MAX_QUANTITY);
});
