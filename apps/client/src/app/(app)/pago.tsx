import { Button } from '@covery/mobile-core/react';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PAYMENT_CHOICES, useCheckout, type PaymentChoice } from '@/lib/checkout-state';
import { theme } from '@/theme';

/**
 * Selección del método de pago. Lo que se envía a la base no cambia:
 * Efectivo → CASH; Tarjeta y Mercado Pago → TRANSFER_MP (el checkout de
 * Mercado Pago acepta tarjetas de crédito y débito).
 * AstroPay todavía no está integrado: se muestra como "Próximamente".
 */
export default function Pago() {
  const { payment, setPayment } = useCheckout();

  function choose(choice: PaymentChoice) {
    setPayment(choice);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.blockTitle}>Agregar un método de pago</Text>
      <View style={styles.block}>
        <MethodRow
          icon="💳"
          choice="CARD"
          selected={payment === 'CARD'}
          onPress={choose}
          badge="Vía Mercado Pago"
        />
        <MethodRow icon="🔵" choice="MERCADO_PAGO" selected={payment === 'MERCADO_PAGO'} onPress={choose} />
        <View style={[styles.row, styles.rowDisabled]} accessible accessibilityLabel="AstroPay, próximamente" accessibilityState={{ disabled: true }}>
          <Text style={styles.icon}>🅰️</Text>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>AstroPay</Text>
            <Text style={styles.rowDetail}>Todavía no disponible en COVERY.</Text>
          </View>
          <View style={styles.soon}>
            <Text style={styles.soonText}>Próximamente</Text>
          </View>
        </View>
      </View>

      <Text style={styles.blockTitle}>Disponibles</Text>
      <View style={styles.block}>
        <MethodRow icon="💵" choice="CASH" selected={payment === 'CASH'} onPress={choose} />
      </View>

      <Button label={payment ? 'Continuar' : 'Elegí un método'} disabled={!payment} onPress={() => router.back()} />
    </ScrollView>
  );
}

function MethodRow({
  icon,
  choice,
  selected,
  onPress,
  badge,
}: {
  icon: string;
  choice: PaymentChoice;
  selected: boolean;
  onPress: (c: PaymentChoice) => void;
  badge?: string;
}) {
  const info = PAYMENT_CHOICES[choice];
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${info.label}. ${info.detail}`}
      onPress={() => onPress(choice)}
      style={({ pressed }) => [styles.row, selected && styles.rowSelected, pressed && { opacity: 0.8 }]}
    >
      <Text style={styles.icon}>{icon}</Text>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{info.label}</Text>
        <Text style={styles.rowDetail}>{info.detail}</Text>
        {badge ? <Text style={styles.badge}>{badge}</Text> : null}
      </View>
      <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.radioDot} /> : null}</View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  blockTitle: { fontSize: 13, fontWeight: '800', color: theme.accent, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 4 },
  block: { backgroundColor: theme.card, borderRadius: 16, borderWidth: 1, borderColor: theme.border, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    borderLeftWidth: 4,
    borderLeftColor: 'transparent',
  },
  rowSelected: { backgroundColor: theme.mint, borderLeftColor: theme.primary },
  rowDisabled: { opacity: 0.6 },
  icon: { fontSize: 24 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, fontWeight: '700', color: theme.text },
  rowDetail: { fontSize: 13, color: theme.muted },
  badge: { fontSize: 12, fontWeight: '700', color: theme.accent, marginTop: 2 },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: theme.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: theme.primary },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: theme.primary },
  soon: { backgroundColor: theme.mintStrong, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  soonText: { fontSize: 12, fontWeight: '700', color: theme.primaryDark },
});
