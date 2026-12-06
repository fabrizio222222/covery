import { createContext, createElement, type ReactNode, useContext } from 'react';

/** Paleta por defecto (la usa la app de repartidor). */
export const colors = {
  bg: '#F6F7F9',
  card: '#FFFFFF',
  text: '#111827',
  muted: '#6B7280',
  border: '#E5E7EB',
  primary: '#E4572E',
  primaryText: '#FFFFFF',
  danger: '#B91C1C',
  dangerBg: '#FEF2F2',
  ok: '#047857',
  okBg: '#ECFDF5',
  warn: '#92400E',
  warnBg: '#FFFBEB',
} as const;

/** Colores que usan los componentes compartidos. Cada app puede dar los suyos. */
export type ThemeColors = { readonly [K in keyof typeof colors]: string };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;

const ThemeContext = createContext<ThemeColors>(colors);

/**
 * Cambia la paleta de los componentes compartidos (Button, Card, Choice…)
 * para toda la app. Sin proveedor se usa `colors`.
 * Pasá un objeto estable (definido fuera de los componentes).
 */
export function ThemeProvider({ colors: palette, children }: { colors: ThemeColors; children: ReactNode }) {
  return createElement(ThemeContext.Provider, { value: palette }, children);
}

export function useThemeColors(): ThemeColors {
  return useContext(ThemeContext);
}
