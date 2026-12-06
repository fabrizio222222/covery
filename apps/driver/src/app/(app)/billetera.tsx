import {
  cashStatus,
  formatMoney,
  friendlyMessage,
  monthRange,
  summarizeWallet,
  type WalletDay,
  type WalletDelivery,
  type WalletSettlement,
} from '@covery/mobile-core';
import { Card, Loading, Muted, Notice, Screen, Subtitle, useRemoteData, useSession } from '@covery/mobile-core/react';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '@/theme';

/**
 * Billetera del repartidor. Todo sale de datos reales:
 *  - entregas del mes: vista driver_order_history (solo las suyas);
 *  - efectivo en mano y límite: tabla drivers;
 *  - rendiciones: RPC driver_cash_settlements.
 * El backend no registra qué parte del envío es del repartidor: se muestra la
 * tarifa de envío de cada entrega, con esa aclaración.
 */
export default function Billetera() {
  const { supabase, session } = useSession();
  const userId = session?.user.id ?? null;
  const today = new Date();
  const [month, setMonth] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const isCurrentMonth = month.y === today.getFullYear() && month.m === today.getMonth();
  const [openDay, setOpenDay] = useState<string | null>(null);

  const data = useRemoteData(
    async () => {
      if (!userId) return null;
      const { from, to } = monthRange(month.y, month.m);

      const [cash, orders, settlements] = await Promise.all([
        supabase.from('drivers').select('cash_on_hand, cash_limit').eq('id', userId).single(),
        supabase
          .from('driver_order_history')
          .select('id, merchant_id, delivery_fee, total_amount, payment_method, delivered_at')
          .eq('status', 'DELIVERED')
          .gte('delivered_at', from.toISOString())
          .lt('delivered_at', to.toISOString())
          .order('delivered_at', { ascending: false })
          .limit(1000),
        supabase.rpc('driver_cash_settlements', { p_from: from.toISOString(), p_to: to.toISOString() }),
      ]);
      if (cash.error) throw cash.error;
      if (orders.error) throw orders.error;

      const deliveries = (orders.data ?? []) as WalletDelivery[];
      const ids = [...new Set(deliveries.map((d) => d.merchant_id))];
      const names = new Map<string, string>();
      if (ids.length > 0) {
        const merchants = await supabase.from('merchants_public').select('id, name').in('id', ids);
        if (merchants.error) throw merchants.error;
        for (const m of merchants.data as { id: string; name: string }[]) names.set(m.id, m.name);
      }

      return {
        cashOnHand: Number(cash.data.cash_on_hand),
        cashLimit: Number(cash.data.cash_limit),
        summary: summarizeWallet(deliveries, settlements.error ? [] : ((settlements.data ?? []) as WalletSettlement[])),
        // Si la RPC de rendiciones falla (p. ej. migración sin aplicar), la
        // billetera igual muestra entregas y efectivo, con un aviso.
        settlementsError: settlements.error ? friendlyMessage(settlements.error) : null,
        names,
      };
    },
    { key: `${userId}:${month.y}-${month.m}` },
  );

  const shiftMonth = (d: number) => {
    setOpenDay(null);
    setMonth(({ y, m }) => {
      const date = new Date(y, m + d, 1);
      return { y: date.getFullYear(), m: date.getMonth() };
    });
  };

  const monthLabel = new Date(month.y, month.m, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });

  return (
    <Screen refreshing={false} onRefresh={data.reload}>
      <View style={styles.monthBar}>
        <MonthButton label="‹" a11y="Mes anterior" onPress={() => shiftMonth(-1)} />
        <Text style={styles.monthLabel}>{monthLabel}</Text>
        <MonthButton label="›" a11y="Mes siguiente" onPress={() => shiftMonth(1)} disabled={isCurrentMonth} />
      </View>

      {data.loading ? (
        <Loading />
      ) : !data.data ? (
        <Notice tone="error">{friendlyMessage(data.error)}</Notice>
      ) : (
        <WalletBody
          {...data.data}
          isCurrentMonth={isCurrentMonth}
          openDay={openDay}
          onToggleDay={(k) => setOpenDay((cur) => (cur === k ? null : k))}
        />
      )}
    </Screen>
  );
}

function WalletBody({
  cashOnHand,
  cashLimit,
  summary,
  settlementsError,
  names,
  isCurrentMonth,
  openDay,
  onToggleDay,
}: {
  cashOnHand: number;
  cashLimit: number;
  summary: ReturnType<typeof summarizeWallet>;
  settlementsError: string | null;
  names: Map<string, string>;
  isCurrentMonth: boolean;
  openDay: string | null;
  onToggleDay: (key: string) => void;
}) {
  const t = summary.totals;
  const cash = cashStatus(cashOnHand, cashLimit);

  return (
    <>
      {/* Acumulado del mes */}
      <View style={styles.hero}>
        <Text style={styles.heroLabel}>Envíos de tus entregas {isCurrentMonth ? 'este mes' : 'en el mes'}</Text>
        <Text style={styles.heroAmount}>{formatMoney(t.fees)}</Text>
        <Text style={styles.heroSub}>
          {t.deliveries} {t.deliveries === 1 ? 'entrega' : 'entregas'}
          {t.deliveries > 0 ? ` · promedio ${formatMoney(t.fees / t.deliveries)} por envío` : ''}
        </Text>
      </View>
      <Muted>
        Es la suma de las tarifas de envío de los pedidos que entregaste. COVERY todavía no registra en el sistema qué parte de
        cada envío te corresponde: consultalo con la administración.
      </Muted>

      {/* Efectivo en mano y límite */}
      <Card>
        <Subtitle>Efectivo en mano</Subtitle>
        <View style={styles.cashRow}>
          <Text style={styles.cashAmount}>{formatMoney(cashOnHand)}</Text>
          <Text style={styles.cashLimit}>de {formatMoney(cashLimit)}</Text>
        </View>
        <View
          style={styles.bar}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(cash.ratio * 100) }}
        >
          <View
            style={[
              styles.barFill,
              { width: `${Math.round(cash.ratio * 100)}%` },
              cash.nearLimit && styles.barWarn,
              cash.atLimit && styles.barFull,
            ]}
          />
        </View>
        {cash.atLimit ? (
          <Notice tone="error">Llegaste al límite: no podés tomar pedidos en efectivo hasta rendir.</Notice>
        ) : cash.nearLimit ? (
          <Notice tone="warn">Te quedan {formatMoney(cash.remaining)} antes del límite. Coordiná una rendición.</Notice>
        ) : (
          <Muted>Podés cobrar {formatMoney(cash.remaining)} más en efectivo antes del límite.</Muted>
        )}
        <View style={styles.rows}>
          <Row label={`Cobrado en efectivo (${t.cashOrders} ${t.cashOrders === 1 ? 'pedido' : 'pedidos'})`} value={`+ ${formatMoney(t.cashCollected)}`} />
          <Row
            label={`Rendido a COVERY (${t.settlements} ${t.settlements === 1 ? 'vez' : 'veces'})`}
            value={`− ${formatMoney(t.settled)}`}
          />
        </View>
        {settlementsError ? <Notice tone="warn">No pudimos cargar tus rendiciones: {settlementsError}</Notice> : null}
        <Muted>
          Cada entrega en efectivo suma el total del pedido a tu efectivo en mano; cada rendición registrada por la administración
          lo descuenta. El efectivo en mano es el saldo acumulado de todos los meses, no solo de este.
        </Muted>
      </Card>

      {/* Mercado Pago */}
      <Card>
        <Subtitle>Pagados con Mercado Pago</Subtitle>
        <Row label={`${t.mpOrders} ${t.mpOrders === 1 ? 'pedido' : 'pedidos'}`} value={formatMoney(t.mpTotal)} />
        <Muted>Ya estaban pagados: no los cobraste en mano y no suman a tu efectivo.</Muted>
      </Card>

      {/* Desglose por día */}
      <Text style={styles.sectionTitle}>Por día</Text>
      {summary.days.length === 0 ? <Muted>No hay entregas ni rendiciones en este mes.</Muted> : null}
      {summary.days.map((d) => (
        <DayCard key={d.key} day={d} names={names} open={openDay === d.key} onToggle={() => onToggleDay(d.key)} />
      ))}
    </>
  );
}

function DayCard({ day, names, open, onToggle }: { day: WalletDay; names: Map<string, string>; open: boolean; onToggle: () => void }) {
  const [y, m, dd] = day.key.split('-').map(Number) as [number, number, number];
  const label = new Date(y, m - 1, dd).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'short' });
  const time = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

  return (
    <Card>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${label}: ${day.deliveries} entregas, envíos ${formatMoney(day.fees)}. ${open ? 'Ocultar' : 'Ver'} detalle`}
        style={styles.dayHead}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.dayLabel}>{label}</Text>
          <Text style={styles.dayMeta}>
            {day.deliveries} {day.deliveries === 1 ? 'entrega' : 'entregas'}
            {day.cashCollected > 0 ? ` · efectivo ${formatMoney(day.cashCollected)}` : ''}
            {day.settled > 0 ? ` · rendido ${formatMoney(day.settled)}` : ''}
          </Text>
        </View>
        <Text style={styles.dayFees}>{formatMoney(day.fees)}</Text>
        <Text style={styles.chevron}>{open ? '▾' : '▸'}</Text>
      </Pressable>

      {open ? (
        <View style={styles.items}>
          {day.items.map((o) => (
            <View key={o.id} style={styles.item}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>
                  {time(o.delivered_at)} · {names.get(o.merchant_id) ?? 'Comercio'}
                </Text>
                <Text style={styles.itemMeta}>
                  {o.payment_method === 'CASH'
                    ? `Efectivo: cobraste ${formatMoney(o.total_amount)}`
                    : `Mercado Pago: ${formatMoney(o.total_amount)} ya pagado`}
                </Text>
              </View>
              <Text style={styles.itemFee}>envío {formatMoney(o.delivery_fee)}</Text>
            </View>
          ))}
          {day.settlementItems.map((s, i) => (
            <View key={`s${i}`} style={[styles.item, styles.settlement]}>
              <Text style={[styles.itemTitle, { flex: 1 }]}>{time(s.settled_at)} · Rendición de efectivo</Text>
              <Text style={styles.settledAmount}>− {formatMoney(s.amount)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

function MonthButton({ label, a11y, onPress, disabled }: { label: string; a11y: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.monthBtn, disabled && { opacity: 0.35 }, pressed && { opacity: 0.7 }]}
    >
      <Text style={styles.monthBtnText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  monthLabel: { fontSize: 18, fontWeight: '800', color: theme.primaryDark, textTransform: 'capitalize' },
  monthBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthBtnText: { fontSize: 24, fontWeight: '800', color: theme.primary },

  hero: { backgroundColor: theme.primaryDark, borderRadius: 20, padding: 18, gap: 4 },
  heroLabel: { color: theme.onPrimaryDarkMuted, fontSize: 14, fontWeight: '700' },
  heroAmount: { color: theme.primaryText, fontSize: 34, fontWeight: '900' },
  heroSub: { color: theme.onPrimaryDarkMuted, fontSize: 14, fontWeight: '600' },

  cashRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  cashAmount: { fontSize: 26, fontWeight: '900', color: theme.primaryDark },
  cashLimit: { fontSize: 15, color: theme.muted, fontWeight: '600' },
  bar: { height: 10, borderRadius: 5, backgroundColor: theme.mintStrong, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 5, backgroundColor: theme.primary },
  barWarn: { backgroundColor: theme.warn },
  barFull: { backgroundColor: theme.danger },

  rows: { gap: 6, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowLabel: { flex: 1, fontSize: 15, color: theme.muted },
  rowValue: { fontSize: 15, fontWeight: '800', color: theme.text },

  sectionTitle: { fontSize: 18, fontWeight: '800', color: theme.primaryDark, marginTop: 4 },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  dayLabel: { fontSize: 16, fontWeight: '800', color: theme.text, textTransform: 'capitalize' },
  dayMeta: { fontSize: 13, color: theme.muted },
  dayFees: { fontSize: 16, fontWeight: '900', color: theme.primary },
  chevron: { fontSize: 16, color: theme.muted },

  items: { gap: 8, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.mint, borderRadius: 10, padding: 10 },
  itemTitle: { fontSize: 14, fontWeight: '700', color: theme.text },
  itemMeta: { fontSize: 13, color: theme.muted },
  itemFee: { fontSize: 14, fontWeight: '800', color: theme.primary },
  settlement: { backgroundColor: theme.warnBg },
  settledAmount: { fontSize: 14, fontWeight: '800', color: theme.warn },
});
