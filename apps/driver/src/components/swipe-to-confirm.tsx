import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, PanResponder, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { theme } from '@/theme';

const KNOB = 56;
const PAD = 4;
/** Fracción del recorrido a partir de la cual se confirma al soltar. */
const THRESHOLD = 0.75;

/**
 * Control "Deslizá para …": arrastrar la perilla hasta el final confirma la
 * acción; si se suelta antes, vuelve. Evita conectarse o desconectarse por
 * un toque accidental en el bolsillo.
 *
 * Accesibilidad: con lector de pantalla se activa con doble toque
 * (accessibilityActions 'activate'), sin tener que deslizar.
 */
export function SwipeToConfirm({
  label,
  busyLabel,
  onConfirm,
  busy = false,
  variant = 'primary',
  disabled = false,
}: {
  label: string;
  busyLabel: string;
  onConfirm: () => void;
  busy?: boolean;
  /** primary: verde lleno (conectarse) · outline: blanco con borde (desconectarse). */
  variant?: 'primary' | 'outline';
  disabled?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const max = Math.max(0, width - KNOB - PAD * 2);
  const live = useRef({ max, busy, disabled, onConfirm });
  live.current = { max, busy, disabled, onConfirm };

  // Al terminar la acción (o si cambia el estado), la perilla vuelve al inicio.
  useEffect(() => {
    if (!busy) Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
  }, [busy, label, x]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !live.current.busy && !live.current.disabled,
        onMoveShouldSetPanResponder: (_e, g) => !live.current.busy && !live.current.disabled && Math.abs(g.dx) > 4,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => x.setValue(Math.max(0, Math.min(live.current.max, g.dx))),
        onPanResponderRelease: (_e, g) => {
          const { max: m } = live.current;
          if (m > 0 && g.dx >= m * THRESHOLD) {
            Animated.timing(x, { toValue: m, duration: 120, useNativeDriver: true }).start(() => live.current.onConfirm());
          } else {
            Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 8 }).start();
          }
        },
        onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [x],
  );

  const outline = variant === 'outline';
  // El texto se desvanece a medida que se desliza.
  const textOpacity = max > 0 ? x.interpolate({ inputRange: [0, max * 0.6], outputRange: [1, 0], extrapolate: 'clamp' }) : 1;

  return (
    <View
      style={[styles.track, outline ? styles.trackOutline : styles.trackPrimary, disabled && { opacity: 0.5 }]}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="button"
      accessibilityLabel={busy ? busyLabel : label}
      accessibilityHint="Doble toque para confirmar"
      accessibilityState={{ busy, disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate' && !busy && !disabled) onConfirm();
      }}
    >
      <Animated.Text
        style={[styles.label, outline ? styles.labelOutline : styles.labelPrimary, { opacity: busy ? 1 : textOpacity }]}
        numberOfLines={1}
      >
        {busy ? busyLabel : label}
      </Animated.Text>
      <Animated.View
        {...pan.panHandlers}
        style={[styles.knob, outline ? styles.knobOutline : styles.knobPrimary, { transform: [{ translateX: x }] }]}
      >
        {busy ? (
          <ActivityIndicator color={outline ? theme.primaryText : theme.primary} />
        ) : (
          <Text style={[styles.arrow, outline ? styles.arrowOutline : styles.arrowPrimary]}>»</Text>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: KNOB + PAD * 2,
    borderRadius: (KNOB + PAD * 2) / 2,
    padding: PAD,
    justifyContent: 'center',
  },
  trackPrimary: { backgroundColor: theme.primary },
  trackOutline: { backgroundColor: theme.card, borderWidth: 2, borderColor: theme.primary },
  label: { position: 'absolute', left: KNOB + 16, right: 16, textAlign: 'center', fontSize: 16, fontWeight: '800' },
  labelPrimary: { color: theme.primaryText },
  labelOutline: { color: theme.primary },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2, alignItems: 'center', justifyContent: 'center' },
  knobPrimary: { backgroundColor: theme.card },
  knobOutline: { backgroundColor: theme.primary },
  arrow: { fontSize: 28, fontWeight: '900', marginTop: -3 },
  arrowPrimary: { color: theme.primary },
  arrowOutline: { color: theme.primaryText },
});
