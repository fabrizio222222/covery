import { EMPTY_CART, cartReducer, type Cart, type CartAction } from '@covery/mobile-core';
import { createContext, useContext, useReducer, type Dispatch, type ReactNode } from 'react';

/** Carrito en memoria: se vacía al cerrar sesión o cerrar la app. */
const CartContext = createContext<{ cart: Cart; dispatch: Dispatch<CartAction> } | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, dispatch] = useReducer(cartReducer, EMPTY_CART);
  return <CartContext.Provider value={{ cart, dispatch }}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart fuera de CartProvider');
  return ctx;
}
