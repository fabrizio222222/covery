import { useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { theme } from '@/theme';

/**
 * Tipografía "de delivery" sin descargar fuentes: condensada, muy gruesa e
 * itálica (sensación de velocidad), con la mejor opción de cada plataforma.
 */
const BRAND_FONT = Platform.select({
  ios: 'AvenirNextCondensed-HeavyItalic',
  android: 'sans-serif-condensed',
  web: '"Arial Black", "Segoe UI Black", "Helvetica Neue", Arial, sans-serif',
});

/** Título del encabezado: COVERY DELIVERY. */
export function BrandTitle() {
  return (
    <View style={styles.brandRow} accessible accessibilityRole="header" accessibilityLabel="COVERY Delivery">
      <Text style={styles.brand} numberOfLines={1}>
        COVERY
      </Text>
      <Text style={[styles.brand, styles.brandAccent]} numberOfLines={1}>
        DELIVERY
      </Text>
    </View>
  );
}

/**
 * Duende repartidor animado (flota y se balancea en bucle). Es decorativo:
 * no recibe toques ni lo leen los lectores de pantalla, y respeta la opción
 * del sistema "reducir movimiento".
 */
export function ElfMascot() {
  const reduceMotion = useReducedMotion();
  const float = useSharedValue(0);
  const sway = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    const ease = Easing.inOut(Easing.sin);
    float.value = withRepeat(withTiming(1, { duration: 1400, easing: ease }), -1, true);
    sway.value = withRepeat(
      withSequence(withTiming(1, { duration: 1100, easing: ease }), withTiming(-1, { duration: 1100, easing: ease })),
      -1,
      true,
    );
  }, [reduceMotion, float, sway]);

  const bodyStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -5 * float.value }, { rotate: `${6 * sway.value}deg` }],
  }));
  // El gorro acompaña con un poco de retraso visual (más inclinación).
  const hatStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${-10 + 8 * sway.value}deg` }] }));
  // La sombra se achica cuando el duende sube.
  const shadowStyle = useAnimatedStyle(() => ({
    opacity: 0.35 - 0.15 * float.value,
    transform: [{ scaleX: 1 - 0.25 * float.value }],
  }));

  return (
    <View
      style={styles.mascotWrap}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      aria-hidden
    >
      <Animated.View style={[styles.elf, bodyStyle]}>
        <Animated.View style={[styles.hatWrap, hatStyle]}>
          <View style={styles.hat} />
          <View style={styles.pompom} />
        </Animated.View>
        <View style={styles.headRow}>
          <View style={[styles.ear, styles.earLeft]} />
          <View style={styles.face}>
            <View style={styles.eyes}>
              <View style={styles.eye} />
              <View style={styles.eye} />
            </View>
            <View style={styles.smile} />
          </View>
          <View style={[styles.ear, styles.earRight]} />
        </View>
        <View style={styles.tunic}>
          <View style={styles.box} />
        </View>
      </Animated.View>
      <Animated.View style={[styles.groundShadow, shadowStyle]} />
    </View>
  );
}

const SKIN = '#FCD9B8';

const styles = StyleSheet.create({
  brandRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  brand: {
    fontFamily: BRAND_FONT,
    fontSize: 20,
    fontWeight: '900',
    fontStyle: Platform.OS === 'ios' ? 'normal' : 'italic',
    letterSpacing: 1,
    color: theme.primaryText,
  },
  brandAccent: { color: theme.brandAccent },

  // Nunca bloquea toques: los botones del encabezado siguen funcionando.
  mascotWrap: { width: 44, height: 50, marginRight: 12, alignItems: 'center', justifyContent: 'flex-end', pointerEvents: 'none' },
  elf: { alignItems: 'center' },
  hatWrap: { alignItems: 'center', marginBottom: -3, zIndex: 1 },
  hat: {
    width: 0,
    height: 0,
    borderLeftWidth: 11,
    borderRightWidth: 11,
    borderBottomWidth: 16,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: theme.brandAccent,
  },
  pompom: { position: 'absolute', top: -4, width: 7, height: 7, borderRadius: 4, backgroundColor: theme.card },
  headRow: { flexDirection: 'row', alignItems: 'center' },
  ear: {
    width: 0,
    height: 0,
    borderTopWidth: 4,
    borderBottomWidth: 4,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
  },
  earLeft: { borderRightWidth: 7, borderRightColor: SKIN, marginRight: -1 },
  earRight: { borderLeftWidth: 7, borderLeftColor: SKIN, marginLeft: -1 },
  face: { width: 18, height: 16, borderRadius: 9, backgroundColor: SKIN, alignItems: 'center', paddingTop: 5, gap: 2 },
  eyes: { flexDirection: 'row', gap: 5 },
  eye: { width: 3, height: 3, borderRadius: 2, backgroundColor: theme.primaryDark },
  smile: {
    width: 7,
    height: 3,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: theme.primaryDark,
  },
  tunic: {
    marginTop: -1,
    width: 20,
    height: 11,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Cajita de delivery que lleva el duende.
  box: { width: 9, height: 7, borderRadius: 1, backgroundColor: '#D97706', borderWidth: 1, borderColor: '#92400E' },
  groundShadow: { marginTop: 2, width: 18, height: 3, borderRadius: 2, backgroundColor: '#000000' },
});
