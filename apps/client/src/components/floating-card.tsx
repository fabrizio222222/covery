import type { ReactNode } from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

/**
 * Inclinación compartida por todas las tarjetas de una lista, según la
 * velocidad de desplazamiento (-1…1). Al dejar de deslizar vuelve a 0 con un
 * resorte. Funciona igual en web (sin `velocity`): se calcula con el delta.
 *
 * Uso: const { tilt, onScroll } = useScrollTilt();
 *      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16}>
 */
export function useScrollTilt() {
  const tilt = useSharedValue(0);
  const lastY = useSharedValue(0);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      const dy = e.contentOffset.y - lastY.value;
      lastY.value = e.contentOffset.y;
      const target = Math.max(-1, Math.min(1, dy / 24));
      tilt.value = withSequence(withTiming(target, { duration: 90 }), withSpring(0, { damping: 11, stiffness: 120 }));
    },
  });

  return { tilt, onScroll };
}

/**
 * Tarjeta con efecto 3D flotante: se eleva, se inclina en perspectiva y su
 * sombra crece al deslizar la lista, al pasar el mouse (web) o al presionarla.
 * Solo es visual: los botones de adentro funcionan igual que antes.
 */
export function FloatingCard({
  tilt,
  style,
  children,
}: {
  tilt: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const lift = useSharedValue(0); // 0 = reposo, 1 = elevada (hover/press)

  const animatedStyle = useAnimatedStyle(() => {
    const t = reduceMotion ? 0 : tilt.value;
    const l = reduceMotion ? 0 : lift.value;
    const motion = Math.abs(t);
    const offsetY = 3 + 9 * l + 6 * motion;
    const blur = 8 + 16 * l + 10 * motion;
    const alpha = 0.08 + 0.12 * l + 0.08 * motion;
    return {
      transform: [
        { perspective: 900 },
        { translateY: -6 * l - 4 * motion },
        { rotateX: `${7 * t}deg` },
        { scale: 1 + 0.02 * l },
      ],
      // Sombra verde bosque, más larga y difusa cuanto más "flota".
      boxShadow: `0px ${offsetY.toFixed(1)}px ${blur.toFixed(1)}px rgba(5, 46, 22, ${alpha.toFixed(3)})`,
    };
  });

  const liftTo = (value: number) => {
    lift.value = withSpring(value, { damping: 14, stiffness: 180 });
  };

  return (
    <Pressable
      // No agrupa a sus hijos para accesibilidad: los botones siguen siendo
      // elementos independientes.
      accessible={false}
      onHoverIn={() => liftTo(1)}
      onHoverOut={() => liftTo(0)}
      onPressIn={() => liftTo(0.7)}
      onPressOut={() => liftTo(0)}
    >
      <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
    </Pressable>
  );
}
