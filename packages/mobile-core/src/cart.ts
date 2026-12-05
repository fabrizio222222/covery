/**
 * Carrito del cliente (estado local, puro). Los precios que guarda son solo
 * para mostrar: el total real lo calcula la base (quote_order / create_order).
 * Un carrito pertenece a un solo comercio.
 */
export interface CartLine {
  productId: string;
  name: string;
  /** Precio de referencia al momento de agregar. */
  price: number;
  quantity: number;
}

export interface Cart {
  merchantId: string | null;
  merchantName: string | null;
  lines: CartLine[];
}

export const EMPTY_CART: Cart = { merchantId: null, merchantName: null, lines: [] };
export const MAX_LINES = 50;
export const MAX_QUANTITY = 100;

export type CartAction =
  | { type: 'add'; merchantId: string; merchantName: string; product: { id: string; name: string; price: number } }
  | { type: 'decrement'; productId: string }
  | { type: 'clear' };

export function cartReducer(cart: Cart, action: CartAction): Cart {
  switch (action.type) {
    case 'clear':
      return EMPTY_CART;
    case 'add': {
      // Agregar de otro comercio reemplaza el carrito (la UI lo confirma antes).
      const base =
        cart.merchantId === action.merchantId
          ? cart
          : { merchantId: action.merchantId, merchantName: action.merchantName, lines: [] };
      const existing = base.lines.find((l) => l.productId === action.product.id);
      if (existing) {
        if (existing.quantity >= MAX_QUANTITY) return base;
        return {
          ...base,
          lines: base.lines.map((l) => (l.productId === action.product.id ? { ...l, quantity: l.quantity + 1 } : l)),
        };
      }
      if (base.lines.length >= MAX_LINES) return base;
      return {
        ...base,
        lines: [
          ...base.lines,
          { productId: action.product.id, name: action.product.name, price: action.product.price, quantity: 1 },
        ],
      };
    }
    case 'decrement': {
      const lines = cart.lines
        .map((l) => (l.productId === action.productId ? { ...l, quantity: l.quantity - 1 } : l))
        .filter((l) => l.quantity > 0);
      return lines.length === 0 ? EMPTY_CART : { ...cart, lines };
    }
  }
}

export function cartItemCount(cart: Cart): number {
  return cart.lines.reduce((n, l) => n + l.quantity, 0);
}

/** Subtotal de referencia (precios al agregar). */
export function cartSubtotal(cart: Cart): number {
  return Math.round(cart.lines.reduce((s, l) => s + l.price * l.quantity, 0) * 100) / 100;
}

/** Ítems en el formato de createOrderInput / quote_order. */
export function cartItems(cart: Cart) {
  return cart.lines.map((l) => ({ productId: l.productId, quantity: l.quantity }));
}
