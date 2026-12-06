import type { ThemeColors } from '@covery/mobile-core/react';

/**
 * Tema de la app de repartidores: la misma identidad COVERY que la app de
 * clientes y el panel de comercios (verde bosque oscuro + blanco).
 *
 * Contraste (WCAG 2.x, calculado). Todo par de texto cumple AAA (≥ 7:1) salvo
 * los badges de estado, que cumplen AA (≥ 4,5:1):
 *  - blanco sobre primary #14532D 9,1:1 · sobre primaryDark #052E16 14,9:1
 *  - onPrimaryDarkMuted sobre primaryDark 12,3:1
 *  - primary sobre bg / mintStrong 8,7 / 8,3:1 · text sobre bg 14,7:1
 */
export const theme = {
  bg: '#F0FDF4',
  card: '#FFFFFF',
  text: '#0F2A1A',
  muted: '#4B5563',
  border: '#D1FAE5',
  primary: '#14532D',
  primaryText: '#FFFFFF',
  danger: '#B91C1C',
  dangerBg: '#FEF2F2',
  ok: '#166534',
  okBg: '#DCFCE7',
  warn: '#92400E',
  warnBg: '#FEF3C7',

  primaryDark: '#052E16',
  accent: '#064E3B',
  brandAccent: '#4ADE80',
  onPrimaryDarkMuted: '#BBF7D0',
  mint: '#F0FDF4',
  mintStrong: '#DCFCE7',
} as const satisfies ThemeColors & Record<string, string>;

/** Encabezado de las pantallas (Stack y Tabs): verde bosque con texto blanco. */
export const headerOptions = {
  headerStyle: { backgroundColor: theme.primaryDark },
  headerTintColor: theme.primaryText,
  headerTitleStyle: { color: theme.primaryText, fontWeight: '700' as const },
  headerShadowVisible: false,
};
