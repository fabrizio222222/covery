import type { ReactNode } from 'react';
import { StyleSheet, View, type ColorValue } from 'react-native';

/**
 * Iconos de línea para la barra inferior. Un solo estilo para los tres:
 * caja de 24×24, trazo de 2 px y esquinas redondeadas. Están hechos con
 * vistas (no imágenes), así que escalan nítidos y toman el color de la
 * pestaña (activo / inactivo) que pasa la navegación.
 */
const STROKE = 2;

interface IconProps {
  color: ColorValue;
  size?: number;
}

function Frame({ size = 24, children }: { size?: number; children: ReactNode }) {
  const scale = size / 24;
  return (
    <View style={[styles.frame, { transform: [{ scale }] }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {children}
    </View>
  );
}

/** Comercios: local con toldo y puerta. */
export function StoreIcon({ color, size }: IconProps) {
  return (
    <Frame size={size}>
      <View style={[styles.awning, { borderColor: color }]} />
      <View style={[styles.storeBody, { borderColor: color }]}>
        <View style={[styles.door, { borderColor: color }]} />
      </View>
    </Frame>
  );
}

/** Mis pedidos: bolsa con manija. */
export function OrdersIcon({ color, size }: IconProps) {
  return (
    <Frame size={size}>
      <View style={[styles.bagHandle, { borderColor: color }]} />
      <View style={[styles.bagBody, { borderColor: color }]}>
        <View style={[styles.bagLine, { backgroundColor: color }]} />
      </View>
    </Frame>
  );
}

/** Cuenta: persona (cabeza y hombros). */
export function AccountIcon({ color, size }: IconProps) {
  return (
    <Frame size={size}>
      <View style={[styles.head, { borderColor: color }]} />
      <View style={[styles.shoulders, { borderColor: color }]} />
    </Frame>
  );
}

const styles = StyleSheet.create({
  frame: { width: 24, height: 24, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 2 },

  // Comercio
  awning: { width: 20, height: 6, borderWidth: STROKE, borderRadius: 2 },
  storeBody: {
    width: 16,
    height: 12,
    borderWidth: STROKE,
    borderTopWidth: 0,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  door: { width: 6, height: 7, borderWidth: STROKE, borderBottomWidth: 0, borderTopLeftRadius: 2, borderTopRightRadius: 2 },

  // Pedidos
  bagHandle: {
    width: 9,
    height: 6,
    marginBottom: -1,
    borderWidth: STROKE,
    borderBottomWidth: 0,
    borderTopLeftRadius: 5,
    borderTopRightRadius: 5,
  },
  bagBody: { width: 18, height: 14, borderWidth: STROKE, borderRadius: 3, alignItems: 'center', paddingTop: 3 },
  bagLine: { width: 8, height: STROKE, borderRadius: 1 },

  // Cuenta
  head: { width: 9, height: 9, borderWidth: STROKE, borderRadius: 5, marginBottom: 2 },
  shoulders: {
    width: 16,
    height: 8,
    borderWidth: STROKE,
    borderBottomWidth: 0,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
});
