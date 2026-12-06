import { useRouter } from 'expo-router';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme } from '@/theme';

export interface CarouselMerchant {
  id: string;
  name: string;
  is_open: boolean;
  logo_url: string | null;
}

const ITEM_WIDTH = 84;
const GAP = 14;

/**
 * Carrusel horizontal con el perfil de cada comercio (foto + nombre). Al
 * tocar uno se abre su carta. Los abiertos van primero.
 */
export function MerchantCarousel({ merchants, title = 'Todos los comercios' }: { merchants: CarouselMerchant[]; title?: string }) {
  const router = useRouter();
  if (merchants.length === 0) return null;
  const sorted = [...merchants].sort((a, b) => Number(b.is_open) - Number(a.is_open) || a.name.localeCompare(b.name, 'es'));

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.count}>{merchants.length}</Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        // Desplazamiento suave que se acomoda en cada perfil al soltar.
        snapToInterval={ITEM_WIDTH + GAP}
        decelerationRate="fast"
        accessibilityRole="list"
      >
        {sorted.map((m) => (
          <Pressable
            key={m.id}
            accessibilityRole="button"
            accessibilityLabel={`${m.name}, ${m.is_open ? 'abierto' : 'cerrado'}. Ver carta`}
            onPress={() => router.push({ pathname: '/comercio/[id]', params: { id: m.id } })}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
          >
            <View style={[styles.avatarRing, !m.is_open && styles.avatarRingClosed]}>
              <View style={styles.avatar}>
                {m.logo_url ? (
                  <Image source={{ uri: m.logo_url }} style={styles.avatarImg} resizeMode="cover" />
                ) : (
                  <Text style={styles.initial}>{(m.name.trim()[0] ?? 'C').toUpperCase()}</Text>
                )}
              </View>
              {m.is_open ? <View style={styles.openDot} /> : null}
            </View>
            <Text style={styles.name} numberOfLines={2}>
              {m.name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    backgroundColor: theme.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.border,
    paddingVertical: 14,
    gap: 10,
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16 },
  title: { fontSize: 18, fontWeight: '800', color: theme.primaryDark },
  count: { fontSize: 13, fontWeight: '700', color: theme.accent },
  row: { paddingHorizontal: 16, gap: GAP },
  item: { width: ITEM_WIDTH, alignItems: 'center', gap: 6 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.96 }] },
  // Anillo verde bosque = abierto; gris = cerrado.
  avatarRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3,
    borderColor: theme.primary,
    padding: 3,
  },
  avatarRingClosed: { borderColor: theme.border },
  avatar: {
    flex: 1,
    borderRadius: 30,
    backgroundColor: theme.mintStrong,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  initial: { fontSize: 24, fontWeight: '800', color: theme.primaryDark },
  openDot: {
    position: 'absolute',
    right: 0,
    bottom: 2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: theme.brandAccent,
    borderWidth: 3,
    borderColor: theme.card,
  },
  name: { fontSize: 12, fontWeight: '700', color: theme.text, textAlign: 'center' },
});
