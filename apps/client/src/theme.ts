import type { ThemeColors } from '@covery/mobile-core/react';

/**
 * Tema de la app de clientes: verde bosque oscuro dominante + blanco, con
 * verdes suaves de apoyo.
 *
 * Contraste (WCAG 2.x, calculado). Todo par de texto cumple AAA (≥ 7:1):
 *  - blanco sobre primary #14532D (botones, pestaña/chip activos)   9,1:1
 *  - blanco sobre primaryDark #052E16 (encabezados, banners)       14,9:1
 *  - blanco sobre accent #064E3B                                    9,7:1
 *  - onPrimaryDarkMuted sobre primaryDark / primary          12,3 / 7,5:1
 *  - brandAccent #4ADE80 sobre primaryDark ("DELIVERY")             8,6:1
 *  - primary sobre bg / mintStrong (precios, chips, stepper)  8,7 / 8,3:1
 *  - text sobre bg 14,7:1 · muted sobre card / bg 7,6 / 7,2:1
 *  - badges: ok/okBg 6,5:1 · warn/warnBg 6,4:1 · danger/dangerBg 5,9:1 (AA)
 */
export const theme = {
  // Base (la usan también los componentes compartidos de mobile-core)
  bg: '#F0FDF4', // verde muy suave: fondo de las pantallas
  card: '#FFFFFF', // superficies limpias
  text: '#0F2A1A', // casi negro con matiz verde
  muted: '#4B5563',
  border: '#D1FAE5',
  primary: '#14532D', // verde bosque: botones, elementos activos, precios
  primaryText: '#FFFFFF',
  danger: '#B91C1C',
  dangerBg: '#FEF2F2',
  ok: '#166534',
  okBg: '#DCFCE7',
  warn: '#92400E',
  warnBg: '#FEF3C7',

  // Extra de la app de clientes
  primaryDark: '#052E16', // verde bosque profundo: encabezados y banners
  accent: '#064E3B', // detalles clave (bordes de tarjetas, foco)
  brandAccent: '#4ADE80', // "DELIVERY" en el encabezado
  onPrimaryDarkMuted: '#BBF7D0', // texto secundario sobre verde oscuro
  mint: '#F0FDF4', // fondos secundarios
  mintStrong: '#DCFCE7', // chips, stepper, placeholders
} as const satisfies ThemeColors & Record<string, string>;

/** Encabezado de las pantallas (Stack y Tabs): verde bosque con texto blanco. */
export const headerOptions = {
  headerStyle: { backgroundColor: theme.primaryDark },
  headerTintColor: theme.primaryText,
  headerTitleStyle: { color: theme.primaryText, fontWeight: '700' as const },
  headerShadowVisible: false,
};
