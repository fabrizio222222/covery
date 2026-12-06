import { formatMoney, friendlyMessage, mapsUrl, PAYMENT_METHOD_LABEL } from '@covery/mobile-core';
import {
  Body,
  Button,
  Card,
  Loading,
  Muted,
  Notice,
  Screen,
  Subtitle,
  useRemoteData,
  useSession,
} from '@covery/mobile-core/react';
import type { PaymentMethod } from '@covery/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { useDriver } from '@/lib/driver';
import { theme } from '@/theme';

interface AvailableOrder {
  order_id: string;
  merchant_name: string;
  merchant_lat: number;
  merchant_lng: number;
  destination_zone_code: string;
  is_interurban: boolean;
  distance_km: number;
  delivery_fee: number;
  total_amount: number;
  payment_method: PaymentMethod;
}

export default function Disponibles() {
  const { supabase } = useSession();
  const { online, reload: reloadDriver } = useDriver();
  const [message, setMessage] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);

  // La base no muestra domicilio ni datos del cliente hasta que el pedido se toma.
  const list = useRemoteData(
    async () => {
      const { data, error } = await supabase.rpc('driver_list_available_orders');
      if (error) throw error;
      return (data ?? []) as AvailableOrder[];
    },
    { enabled: online, intervalMs: 15_000 },
  );

  async function claim(orderId: string) {
    setMessage(null);
    setClaiming(orderId);
    const { error } = await supabase.rpc('driver_claim_order', { p_order_id: orderId });
    setClaiming(null);
    if (error) {
      setMessage(friendlyMessage(error));
      list.reload();
      return;
    }
    reloadDriver();
    router.push('/pedido-activo');
  }

  if (!online) {
    return (
      <Screen>
        <Notice>Conectate desde Inicio para ver pedidos disponibles.</Notice>
      </Screen>
    );
  }
  if (list.loading) return <Loading />;

  return (
    <Screen refreshing={false} onRefresh={list.reload}>
      {message ? <Notice tone="error">{message}</Notice> : null}
      {list.error ? <Notice tone="error">{friendlyMessage(list.error)}</Notice> : null}
      <View style={styles.hero}>
        <Text style={styles.heroTitle}>Pedidos listos para retirar</Text>
        <Text style={styles.heroText}>
          {list.data?.length ? `${list.data.length} en tu zona` : 'Sin pedidos por ahora'} · se actualiza solo
        </Text>
      </View>
      {list.data?.length === 0 ? <Muted>No hay pedidos listos en tu zona. Deslizá hacia abajo para actualizar.</Muted> : null}
      {list.data?.map((o) => (
        <Card key={o.order_id}>
          <View style={styles.head}>
            <Subtitle>{o.merchant_name}</Subtitle>
            <View style={styles.fee}>
              <Text style={styles.feeLabel}>Envío</Text>
              <Text style={styles.feeValue}>{formatMoney(o.delivery_fee)}</Text>
            </View>
          </View>
          <View style={styles.chips}>
            <Text style={styles.chip}>{o.distance_km} km</Text>
            {o.is_interurban ? <Text style={styles.chip}>Interurbano · {o.destination_zone_code}</Text> : null}
            <Text style={[styles.chip, o.payment_method === 'CASH' && styles.chipCash]}>
              {PAYMENT_METHOD_LABEL[o.payment_method]}
              {o.payment_method === 'CASH' ? ` · cobrás ${formatMoney(o.total_amount)}` : ' · ya pagado'}
            </Text>
          </View>
          <Body>La dirección completa del cliente aparece al tomar el pedido.</Body>
          <Button
            label="Ver comercio en el mapa"
            variant="secondary"
            onPress={() => void Linking.openURL(mapsUrl(o.merchant_lat, o.merchant_lng))}
          />
          <Button label="Tomar pedido" onPress={() => claim(o.order_id)} loading={claiming === o.order_id} disabled={claiming !== null} />
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: theme.primaryDark, borderRadius: 20, padding: 18, gap: 4 },
  heroTitle: { color: theme.primaryText, fontSize: 20, fontWeight: '900' },
  heroText: { color: theme.onPrimaryDarkMuted, fontSize: 14, fontWeight: '600' },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  fee: { backgroundColor: theme.mintStrong, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, alignItems: 'flex-end' },
  feeLabel: { fontSize: 11, fontWeight: '700', color: theme.accent },
  feeValue: { fontSize: 18, fontWeight: '900', color: theme.primaryDark },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.primary,
    backgroundColor: theme.mint,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  chipCash: { color: theme.warn, backgroundColor: theme.warnBg, borderColor: theme.warnBg },
});
