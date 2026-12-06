import { formatMoney } from '@covery/mobile-core';
import { useSession } from '@covery/mobile-core/react';
import { router, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Animated, BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDriver } from '@/lib/driver';
import { useDriverDetails, VEHICLE_LABEL } from '@/lib/driver-details';
import { unregisterPush } from '@/lib/push';
import { theme } from '@/theme';

/**
 * Menú lateral del repartidor (capa sobre Inicio). Todo lo que muestra sale
 * de la base: nombre (profiles), estado de conexión, vehículo y zona
 * (drivers/zones) y efectivo en mano.
 */
export function DriverDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const panelWidth = Math.min(340, Math.round(width * 0.86));
  const progress = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) setMounted(true);
    Animated.timing(progress, { toValue: open ? 1 : 0, duration: 220, useNativeDriver: true }).start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
  }, [open, progress]);

  // Android: "atrás" cierra el menú en lugar de salir de la app.
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  if (!mounted) return null;

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-panelWidth, 0] });

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View style={[styles.backdrop, { opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cerrar menú" />
      </Animated.View>
      <Animated.View style={[styles.panel, { width: panelWidth, transform: [{ translateX }] }]}>
        <DrawerContent topInset={insets.top} bottomInset={insets.bottom} onClose={onClose} />
      </Animated.View>
    </View>
  );
}

function DrawerContent({ topInset, bottomInset, onClose }: { topInset: number; bottomInset: number; onClose: () => void }) {
  const { supabase } = useSession();
  const { driver, online, setOnline } = useDriver();
  const { details } = useDriverDetails();
  const [leaving, setLeaving] = useState(false);

  const go = (href: Href) => {
    onClose();
    router.push(href);
  };

  const signOut = () => {
    Alert.alert('Cerrar sesión', online ? 'Te vamos a desconectar y cerrar la sesión.' : '¿Querés cerrar la sesión?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Cerrar sesión',
        style: 'destructive',
        onPress: async () => {
          setLeaving(true);
          // Primero desconectarse: no queda figurando disponible.
          if (online) await setOnline(false);
          await unregisterPush(supabase);
          await supabase.auth.signOut({ scope: 'local' });
        },
      },
    ]);
  };

  const vehicleLine = [VEHICLE_LABEL[driver.vehicle_type], details.zoneName].filter(Boolean).join(' · ');

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: bottomInset + 24 }} bounces={false}>
      {/* Cabecera verde */}
      <View style={[styles.header, { paddingTop: topInset + 16 }]}>
        <View style={styles.headerTop}>
          <Text style={styles.brand}>covery</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Cerrar menú" hitSlop={12} style={styles.close}>
            <Text style={styles.closeText}>✕</Text>
          </Pressable>
        </View>
        <View style={styles.identity}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{details.initials}</Text>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.hello} numberOfLines={1}>
              Hola, {details.firstName}
            </Text>
            <View style={[styles.badge, online ? styles.badgeOn : styles.badgeOff]}>
              <View style={[styles.badgeDot, online && styles.badgeDotOn]} />
              <Text style={[styles.badgeText, online && styles.badgeTextOn]}>{online ? 'Conectado' : 'Desconectado'}</Text>
            </View>
          </View>
        </View>
        <Text style={styles.vehicle}>{vehicleLine}</Text>
        <Text style={styles.cash}>
          Efectivo en mano: {formatMoney(driver.cash_on_hand)} de {formatMoney(driver.cash_limit)}
        </Text>
      </View>

      {/* Mi credencial */}
      <Pressable
        style={({ pressed }) => [styles.credential, pressed && styles.pressed]}
        onPress={() => go('/credencial')}
        accessibilityRole="button"
        accessibilityLabel="Mi credencial. Ver"
      >
        <View style={styles.credIcon}>
          <Text style={styles.credIconText}>ID</Text>
        </View>
        <Text style={styles.credLabel}>Mi credencial</Text>
        <Text style={styles.credAction}>Ver</Text>
      </Pressable>

      {/* Accesos frecuentes */}
      <Text style={styles.section}>Accesos frecuentes</Text>
      <View style={styles.tiles}>
        <Tile title="Historial" subtitle="Tus entregas" glyph="↺" onPress={() => go('/historial')} />
        <Tile title="Billetera" subtitle="Mes y por día" glyph="$" onPress={() => go('/billetera')} />
      </View>

      {/* Opciones */}
      <View style={styles.list}>
        <Item label="Mi perfil" glyph="◉" onPress={() => go('/perfil')} />
        <Item label="Mi vehículo" glyph="➜" onPress={() => go('/vehiculo')} />
        <Item label="Centro de ayuda" glyph="?" onPress={() => go('/ayuda')} />
        <Item label="Configuración" glyph="⚙" onPress={() => go('/configuracion')} />
        <Item label={leaving ? 'Cerrando sesión…' : 'Cerrar sesión'} glyph="⎋" danger onPress={signOut} disabled={leaving} />
      </View>
    </ScrollView>
  );
}

function Tile({ title, subtitle, glyph, onPress }: { title: string; subtitle: string; glyph: string; onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${subtitle}`}
    >
      <View style={styles.tileIcon}>
        <Text style={styles.tileGlyph}>{glyph}</Text>
      </View>
      <Text style={styles.tileTitle}>{title}</Text>
      <Text style={styles.tileSub}>{subtitle}</Text>
    </Pressable>
  );
}

function Item({
  label,
  glyph,
  onPress,
  danger,
  disabled,
}: {
  label: string;
  glyph: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.item, pressed && styles.pressed, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={[styles.itemIcon, danger && styles.itemIconDanger]}>
        <Text style={[styles.itemGlyph, danger && { color: theme.danger }]}>{glyph}</Text>
      </View>
      <Text style={[styles.itemLabel, danger && { color: theme.danger }]}>{label}</Text>
      {danger ? null : <Text style={styles.chevron}>›</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(5, 46, 22, 0.55)' },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: theme.bg,
    borderTopRightRadius: 24,
    borderBottomRightRadius: 24,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.75 },

  header: { backgroundColor: theme.primaryDark, paddingHorizontal: 20, paddingBottom: 20, gap: 10 },
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { color: theme.brandAccent, fontSize: 22, fontWeight: '900', fontStyle: 'italic', letterSpacing: 0.5 },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  closeText: { color: theme.primaryText, fontSize: 16, fontWeight: '800' },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: theme.mintStrong,
    borderWidth: 3,
    borderColor: theme.brandAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 22, fontWeight: '900', color: theme.primaryDark },
  hello: { color: theme.primaryText, fontSize: 21, fontWeight: '900' },
  badge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeOn: { backgroundColor: theme.brandAccent },
  badgeOff: { backgroundColor: 'rgba(255,255,255,0.14)' },
  badgeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.onPrimaryDarkMuted },
  badgeDotOn: { backgroundColor: theme.primaryDark },
  badgeText: { fontSize: 12, fontWeight: '800', color: theme.onPrimaryDarkMuted },
  badgeTextOn: { color: theme.primaryDark },
  vehicle: { color: theme.onPrimaryDarkMuted, fontSize: 14, fontWeight: '700' },
  cash: { color: theme.onPrimaryDarkMuted, fontSize: 13 },

  credential: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    margin: 16,
    marginBottom: 4,
    padding: 14,
    borderRadius: 16,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
  },
  credIcon: { width: 40, height: 28, borderRadius: 6, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center' },
  credIconText: { color: theme.primaryText, fontWeight: '900', fontSize: 12 },
  credLabel: { flex: 1, fontSize: 16, fontWeight: '800', color: theme.text },
  credAction: { fontSize: 15, fontWeight: '800', color: theme.primary },

  section: { marginTop: 16, marginHorizontal: 20, fontSize: 13, fontWeight: '800', color: theme.muted, letterSpacing: 0.5, textTransform: 'uppercase' },
  tiles: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, marginTop: 10 },
  tile: { flex: 1, minHeight: 112, borderRadius: 18, padding: 14, backgroundColor: theme.primary, gap: 4 },
  tileIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  tileGlyph: { color: theme.primaryText, fontSize: 20, fontWeight: '900' },
  tileTitle: { color: theme.primaryText, fontSize: 17, fontWeight: '900' },
  tileSub: { color: theme.onPrimaryDarkMuted, fontSize: 13 },

  list: { marginTop: 16, marginHorizontal: 16, borderRadius: 16, backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 56, borderBottomWidth: 1, borderBottomColor: theme.border },
  itemIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: theme.mintStrong, alignItems: 'center', justifyContent: 'center' },
  itemIconDanger: { backgroundColor: theme.dangerBg },
  itemGlyph: { fontSize: 16, fontWeight: '900', color: theme.primary },
  itemLabel: { flex: 1, fontSize: 16, fontWeight: '700', color: theme.text },
  chevron: { fontSize: 22, color: theme.muted },
});
