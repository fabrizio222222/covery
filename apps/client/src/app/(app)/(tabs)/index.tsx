import { formatMoney } from '@covery/mobile-core';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useCart } from '@/lib/cart';
import { CATEGORIES, categoryLabel } from '@/lib/categories';
import { addressTitle, useCheckout } from '@/lib/checkout-state';
import { FloatingCard, useScrollTilt } from '@/components/floating-card';
import { MerchantCarousel } from '@/components/merchant-carousel';
import { theme } from '@/theme';

type Zone = {
  id: string;
  name: string;
};

type Merchant = {
  id: string;
  name: string;
  category: string;
  is_open: boolean;
  prep_time_minutes: number;
  zone_id: string | null;
  logo_url: string | null;
  banner_url: string | null;
};

type ProductHit = {
  id: string;
  name: string;
  price: number;
  image_url: string | null;
  merchant_id: string;
};

/** Escapa los comodines de ILIKE para buscar el texto tal cual. */
function likePattern(q: string) {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export default function HomeIndex() {
  const router = useRouter();
  const { cart } = useCart();
  const { address } = useCheckout();
  const { tilt, onScroll } = useScrollTilt();

  const [zones, setZones] = useState<Zone[]>([]);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [productHits, setProductHits] = useState<ProductHit[]>([]);
  const [searchingProducts, setSearchingProducts] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [zonesRes, merchantsRes] = await Promise.all([
        supabase.from('zones').select('id, name').order('name'),
        supabase
          .from('merchants_public')
          .select('id, name, category, is_open, prep_time_minutes, zone_id, logo_url, banner_url')
          .order('name'),
      ]);

      if (zonesRes.error) throw zonesRes.error;
      if (merchantsRes.error) throw merchantsRes.error;

      setZones((zonesRes.data ?? []) as Zone[]);
      setMerchants((merchantsRes.data ?? []) as Merchant[]);
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'No se pudieron cargar los comercios.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Búsqueda de productos (con pausa para no consultar en cada tecla). RLS
  // solo devuelve productos disponibles de comercios públicos.
  const query = search.trim();
  useEffect(() => {
    if (query.length < 2) {
      setProductHits([]);
      setSearchingProducts(false);
      return;
    }
    let cancelled = false;
    setSearchingProducts(true);
    const timer = setTimeout(async () => {
      const { data } = await supabase
        .from('products')
        .select('id, name, price, image_url, merchant_id')
        .eq('is_available', true)
        .ilike('name', likePattern(query))
        .order('name')
        .limit(20);
      if (cancelled) return;
      setProductHits(((data ?? []) as ProductHit[]).map((p) => ({ ...p, price: Number(p.price) })));
      setSearchingProducts(false);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const merchantById = useMemo(() => new Map(merchants.map((m) => [m.id, m])), [merchants]);

  const filteredMerchants = useMemo(() => {
    const q = query.toLowerCase();
    return merchants.filter((m) => {
      if (selectedCategory !== 'all' && m.category !== selectedCategory) return false;
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || categoryLabel(m.category).toLowerCase().includes(q);
    });
  }, [merchants, query, selectedCategory]);

  const visibleProductHits = productHits.filter((p) => {
    const m = merchantById.get(p.merchant_id);
    return !!m && (selectedCategory === 'all' || m.category === selectedCategory);
  });

  const cartCount = useMemo(
    () => (cart.lines ?? []).reduce((acc: number, l: any) => acc + Number(l.quantity ?? 1), 0),
    [cart.lines],
  );

  const openMerchant = (id: string) => router.push({ pathname: '/comercio/[id]', params: { id } });

  if (loading && merchants.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  const renderMerchant = (m: Merchant) => (
    <Pressable
      key={m.id}
      accessibilityRole="button"
      accessibilityLabel={`${m.name}, ${m.is_open ? 'abierto' : 'cerrado'}. Ver carta`}
      onPress={() => openMerchant(m.id)}
      style={({ pressed }) => [styles.merchantCard, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.merchantBanner}>
        {m.banner_url ? <Image source={{ uri: m.banner_url }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
        <View style={[styles.badge, styles.bannerBadge, { backgroundColor: m.is_open ? theme.okBg : theme.warnBg }]}>
          <Text style={[styles.badgeText, { color: m.is_open ? theme.ok : theme.warn }]}>
            {m.is_open ? 'Abierto' : 'Cerrado'}
          </Text>
        </View>
      </View>
      <View style={styles.merchantBody}>
        <View style={styles.logo}>
          {m.logo_url ? (
            <Image source={{ uri: m.logo_url }} style={styles.logoImg} resizeMode="cover" />
          ) : (
            <Text style={styles.logoInitial}>{(m.name.trim()[0] ?? 'C').toUpperCase()}</Text>
          )}
        </View>
        <View style={styles.cardInfo}>
          <Text style={styles.merchantName} numberOfLines={1}>
            {m.name}
          </Text>
          <Text style={styles.muted}>
            {categoryLabel(m.category)} · {m.prep_time_minutes} min
          </Text>
        </View>
        <Text style={styles.seeMenu}>Ver carta ›</Text>
      </View>
    </Pressable>
  );

  return (
    <Animated.ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      onScroll={onScroll}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} tintColor={theme.primary} colors={[theme.primary]} />}
    >
      {/* Dirección actual + carrito */}
      <View style={styles.addressRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Entregar en ${addressTitle(address)}. Cambiar dirección`}
          onPress={() => router.push('/direccion')}
          style={styles.addressBtn}
        >
          <Text style={styles.addressLabel}>📍 Entregar en</Text>
          <Text style={styles.addressValue} numberOfLines={1}>
            {addressTitle(address)} ▾
          </Text>
        </Pressable>
        {cartCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Carrito, ${cartCount} productos`}
            onPress={() => router.push('/checkout')}
            style={styles.cartPill}
          >
            <Text style={styles.cartPillText}>🛍 {cartCount}</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Búsqueda principal destacada */}
      <View style={styles.hero}>
        <Text style={styles.heroTitle}>¿Qué querés pedir hoy?</Text>
        <Text style={styles.heroSub}>Comercios de la Comarca Andina, a tu puerta.</Text>
        <View style={styles.searchBox}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Buscá productos o comercios"
            placeholderTextColor={theme.muted}
            style={styles.searchInput}
            returnKeyType="search"
            accessibilityLabel="Buscar productos o comercios"
          />
          {search.length > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Borrar búsqueda" onPress={() => setSearch('')} style={styles.clearBtn}>
              <Text style={styles.clearBtnText}>✕</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {errorMsg ? (
        <View style={[styles.banner, { backgroundColor: theme.dangerBg }]}>
          <Text style={[styles.bannerText, { color: theme.danger }]}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* Rubros */}
      <Text style={styles.sectionTitle}>Rubros</Text>
      <View style={styles.categoryGrid}>
        {[{ value: 'all', label: 'Todos', icon: '✨' }, ...CATEGORIES].map((cat) => {
          const active = selectedCategory === cat.value;
          return (
            <Pressable
              key={cat.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setSelectedCategory(cat.value)}
              style={[styles.categoryTile, active && styles.categoryTileActive]}
            >
              <Text style={styles.categoryIcon}>{cat.icon}</Text>
              <Text style={[styles.categoryText, active && styles.categoryTextActive]}>{cat.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Resultados de productos (solo al buscar) */}
      {query.length >= 2 ? (
        <View style={styles.zoneBlock}>
          <Text style={styles.sectionTitle}>Productos</Text>
          {searchingProducts && visibleProductHits.length === 0 ? (
            <ActivityIndicator color={theme.primary} />
          ) : visibleProductHits.length === 0 ? (
            <Text style={styles.muted}>No encontramos productos con “{query}”.</Text>
          ) : (
            <View style={styles.productGrid}>
              {visibleProductHits.map((p) => (
                <View key={p.id} style={styles.productCell}>
                  <FloatingCard tilt={tilt} style={styles.productCard}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${p.name}, ${formatMoney(p.price)}`}
                      onPress={() => router.push({ pathname: '/producto/[id]', params: { id: p.id } })}
                    >
                      <View style={styles.productPhoto}>
                        {p.image_url ? (
                          <Image source={{ uri: p.image_url }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                        ) : (
                          <Text style={styles.logoInitial}>{(p.name.trim()[0] ?? 'P').toUpperCase()}</Text>
                        )}
                      </View>
                      <View style={styles.productInfo}>
                        <Text style={styles.productPrice}>{formatMoney(p.price)}</Text>
                        <Text style={styles.productName} numberOfLines={2}>
                          {p.name}
                        </Text>
                        <Text style={styles.muted} numberOfLines={1}>
                          {merchantById.get(p.merchant_id)?.name}
                        </Text>
                      </View>
                    </Pressable>
                  </FloatingCard>
                </View>
              ))}
            </View>
          )}
        </View>
      ) : null}

      {/* Comercios */}
      <Text style={styles.sectionTitle}>{query ? 'Comercios' : 'Comercios cerca tuyo'}</Text>
      {merchants.length === 0 ? (
        <Text style={styles.muted}>Todavía no hay comercios disponibles.</Text>
      ) : filteredMerchants.length === 0 ? (
        <Text style={styles.muted}>No hay comercios que coincidan con el filtro.</Text>
      ) : zones.length > 0 ? (
        zones.map((zone) => {
          const zoneMerchants = filteredMerchants.filter((m) => m.zone_id === zone.id);
          if (zoneMerchants.length === 0) return null;
          return (
            <View key={zone.id} style={styles.zoneBlock}>
              <View style={styles.zoneHeader}>
                <Text style={styles.zoneTitle}>{zone.name}</Text>
                <Text style={styles.muted}>{zoneMerchants.length}</Text>
              </View>
              <View style={styles.cardList}>{zoneMerchants.map(renderMerchant)}</View>
            </View>
          );
        })
      ) : (
        <View style={styles.cardList}>{filteredMerchants.map(renderMerchant)}</View>
      )}

      {/* Abajo de todo, justo encima de la barra inferior: perfiles de todos
          los comercios disponibles en un carrusel horizontal. */}
      <MerchantCarousel merchants={merchants} />
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg },
  muted: { fontSize: 13, color: theme.muted },

  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  addressBtn: {
    flex: 1,
    backgroundColor: theme.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  addressLabel: { fontSize: 12, fontWeight: '600', color: theme.muted },
  addressValue: { fontSize: 15, fontWeight: '700', color: theme.primaryDark },
  cartPill: { backgroundColor: theme.primary, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 999 },
  cartPillText: { color: theme.primaryText, fontSize: 14, fontWeight: '700' },

  hero: { backgroundColor: theme.primaryDark, borderRadius: 20, padding: 18, gap: 6 },
  heroTitle: { fontSize: 24, fontWeight: '800', color: theme.primaryText },
  heroSub: { fontSize: 14, color: theme.onPrimaryDarkMuted, marginBottom: 6 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.card,
    borderRadius: 14,
    paddingHorizontal: 12,
    minHeight: 52,
    gap: 8,
  },
  searchIcon: { fontSize: 16 },
  searchInput: { flex: 1, fontSize: 16, color: theme.text, paddingVertical: 12 },
  clearBtn: { padding: 8 },
  clearBtnText: { color: theme.primary, fontSize: 16, fontWeight: '700' },

  banner: { borderRadius: 12, padding: 12 },
  bannerText: { fontSize: 14, fontWeight: '600' },

  sectionTitle: { fontSize: 18, fontWeight: '800', color: theme.primaryDark, marginTop: 4 },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  categoryTile: {
    flexGrow: 1,
    flexBasis: '22%',
    minWidth: 72,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: theme.mintStrong,
    borderWidth: 1,
    borderColor: theme.mintStrong,
  },
  categoryTileActive: { backgroundColor: theme.primary, borderColor: theme.primary },
  categoryIcon: { fontSize: 22 },
  categoryText: { fontSize: 13, fontWeight: '700', color: theme.primaryDark },
  categoryTextActive: { color: theme.primaryText },

  zoneBlock: { gap: 10 },
  zoneHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  zoneTitle: { fontSize: 16, fontWeight: '700', color: theme.accent },
  cardList: { gap: 12 },

  merchantCard: {
    backgroundColor: theme.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'hidden',
  },
  merchantBanner: { height: 96, backgroundColor: theme.accent },
  bannerBadge: { position: 'absolute', top: 10, right: 10 },
  merchantBody: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  logo: {
    width: 52,
    height: 52,
    borderRadius: 26,
    marginTop: -34,
    backgroundColor: theme.mintStrong,
    borderWidth: 3,
    borderColor: theme.card,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImg: { width: '100%', height: '100%' },
  logoInitial: { fontSize: 22, fontWeight: '800', color: theme.primaryDark },
  cardInfo: { flex: 1, gap: 2 },
  merchantName: { fontSize: 16, fontWeight: '800', color: theme.text },
  seeMenu: { fontSize: 13, fontWeight: '700', color: theme.primary },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 12, fontWeight: '700' },

  productGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  productCell: { width: '50%', padding: 6 },
  productCard: {
    backgroundColor: theme.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'hidden',
  },
  productPhoto: { height: 110, backgroundColor: theme.mintStrong, alignItems: 'center', justifyContent: 'center' },
  productInfo: { padding: 10, gap: 2 },
  productPrice: { fontSize: 15, fontWeight: '800', color: theme.primary },
  productName: { fontSize: 14, fontWeight: '700', color: theme.text },
});
