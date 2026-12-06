import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { type ThemeColors, space, useThemeColors } from './theme.ts';

export function Screen({
  children,
  refreshing,
  onRefresh,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const { s } = useStyles();
  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.screenContent}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing ?? false} onRefresh={onRefresh} /> : undefined}
    >
      {children}
    </ScrollView>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const { s } = useStyles();
  return <Text style={s.title} accessibilityRole="header">{children}</Text>;
}

export function Subtitle({ children }: { children: ReactNode }) {
  const { s } = useStyles();
  return <Text style={s.subtitle}>{children}</Text>;
}

export function Body({ children }: { children: ReactNode }) {
  const { s } = useStyles();
  return <Text style={s.body}>{children}</Text>;
}

export function Muted({ children }: { children: ReactNode }) {
  const { s } = useStyles();
  return <Text style={s.muted}>{children}</Text>;
}

export function Card({ children }: { children: ReactNode }) {
  const { s } = useStyles();
  return <View style={s.card}>{children}</View>;
}

export function PressableCard({
  children,
  onPress,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const { s } = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [s.card, pressed && { opacity: 0.7 }]}
    >
      {children}
    </Pressable>
  );
}

export function Row({ children }: { children: ReactNode }) {
  const { s } = useStyles();
  return <View style={s.row}>{children}</View>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  disabled?: boolean;
}) {
  const { c, s } = useStyles();
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      onPress={inactive ? undefined : onPress}
      style={({ pressed }) => [
        s.button,
        variant === 'secondary' && s.buttonSecondary,
        variant === 'danger' && s.buttonDanger,
        (pressed || inactive) && { opacity: 0.6 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'secondary' ? c.text : c.primaryText} />
      ) : (
        <Text style={[s.buttonText, variant === 'secondary' && s.buttonSecondaryText]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, error, ...input }: TextInputProps & { label: string; error?: string | undefined }) {
  const { c, s } = useStyles();
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        placeholderTextColor={c.muted}
        style={[s.input, error ? { borderColor: c.danger } : null]}
        {...input}
      />
      {error ? <Text style={s.fieldError}>{error}</Text> : null}
    </View>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'ok' | 'warn'; children: ReactNode }) {
  const { c, s } = useStyles();
  const palette = {
    info: { bg: c.card, fg: c.text },
    error: { bg: c.dangerBg, fg: c.danger },
    ok: { bg: c.okBg, fg: c.ok },
    warn: { bg: c.warnBg, fg: c.warn },
  }[tone];
  return (
    <View style={[s.notice, { backgroundColor: palette.bg }]} accessibilityLiveRegion="polite">
      <Text style={{ color: palette.fg }}>{children}</Text>
    </View>
  );
}

export function Badge({ label, tone = 'info' }: { label: string; tone?: 'info' | 'ok' | 'warn' | 'error' }) {
  const { c, s } = useStyles();
  const fg = { info: c.muted, ok: c.ok, warn: c.warn, error: c.danger }[tone];
  return <Text style={[s.badge, { color: fg, borderColor: fg }]}>{label}</Text>;
}

export function Loading() {
  const { s } = useStyles();
  return (
    <View style={s.center}>
      <ActivityIndicator />
    </View>
  );
}

export function Choice<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  const { c, s } = useStyles();
  return (
    <View style={s.row}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="radio"
          accessibilityState={{ selected: value === o.value }}
          onPress={() => onChange(o.value)}
          style={[s.choice, value === o.value && s.choiceSelected]}
        >
          <Text style={value === o.value ? { color: c.primaryText } : { color: c.text }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Los estilos dependen de la paleta activa; se arman una vez por paleta.
const styleCache = new WeakMap<ThemeColors, ReturnType<typeof makeStyles>>();

function useStyles() {
  const c = useThemeColors();
  let s = styleCache.get(c);
  if (!s) {
    s = makeStyles(c);
    styleCache.set(c, s);
  }
  return { c, s };
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    screenContent: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
    title: { fontSize: 22, fontWeight: '700', color: c.text },
    subtitle: { fontSize: 17, fontWeight: '600', color: c.text },
    body: { fontSize: 15, color: c.text },
    muted: { fontSize: 14, color: c.muted },
    card: {
      backgroundColor: c.card,
      borderRadius: 12,
      padding: space.lg,
      gap: space.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
    },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
    button: {
      backgroundColor: c.primary,
      paddingVertical: space.md,
      paddingHorizontal: space.lg,
      borderRadius: 10,
      alignItems: 'center',
      minHeight: 48,
      justifyContent: 'center',
    },
    buttonSecondary: { backgroundColor: c.card, borderWidth: 1, borderColor: c.border },
    buttonSecondaryText: { color: c.text },
    buttonDanger: { backgroundColor: c.danger },
    buttonText: { color: c.primaryText, fontWeight: '600', fontSize: 16 },
    field: { gap: space.xs },
    label: { fontSize: 14, fontWeight: '600', color: c.text },
    input: {
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: space.md,
      paddingVertical: space.md,
      fontSize: 16,
      color: c.text,
    },
    fieldError: { color: c.danger, fontSize: 13 },
    notice: { borderRadius: 10, padding: space.md, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border },
    badge: {
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderRadius: 999,
      paddingHorizontal: space.sm,
      paddingVertical: 2,
      fontSize: 12,
      overflow: 'hidden',
    },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
    choice: {
      paddingVertical: space.sm,
      paddingHorizontal: space.md,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.card,
    },
    choiceSelected: { backgroundColor: c.primary, borderColor: c.primary },
  });
}
