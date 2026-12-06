import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import Animated from 'react-native-reanimated';
import { z } from 'zod';
import { supabase } from '../../../lib/supabase';
import { useCart } from '../../../lib/cart';
import { theme } from '../../../theme';
import { FloatingCard, useScrollTilt } from '../../../components/floating-card';

const uuid = z.string().uuid();

const moneyFmt = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 0,
});

function formatPrice(value: number) {
  return moneyFmt.format(Number.isFinite(value) ? value : 0);
}

type Product = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  image_url?: string | null;
  section?: string | null;
};

type MerchantDetail = {
  id: string;
  name: string;
  is_open: boolean;
  visual_reference: string;
  logo_url: string | null;
  banner_url: string | null;
};

type CatalogData = {
  merchant: MerchantDetail;
  products: Product[];
};

function ProductVisual({ uri, name }: { uri?: string | null; name: string }) {
  if (uri && uri.trim().length > 0) {
    return (
      <Image
        source={{ uri }}
        style={styles.productImage}
        resizeMode="cover"
        accessibilityLabel={name}
      />
    );
  }

  const initial = (name.trim()[0] || 'C').toUpperCase();
  return (
    <View style={styles.productPlaceholder} accessibilityLabel={name}>
      <Text style={styles.productPlaceholderText}>{initial}</Text>
    </View>
  );
}

export default function Comercio() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = uuid.safeParse(rawId).success ? rawId! : null;
  const { cart, dispatch } = useCart();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [data, setData] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Inclinación 3D de las tarjetas según la velocidad de desplazamiento.
  const { tilt, onScroll } = useScrollTilt();

  const loadCatalog = useCallback(async () => {
    if (!id) {
      setData(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const [merchantRes, productsRes] = await Promise.all([
        supabase
          .from('merchants_public')
          .select('id, name, is_open, visual_reference, logo_url, banner_url')
          .eq('id', id)
          .maybeSingle(),
        supabase
          .from('products')
          .select('id, name, description, price, image_url')
          .eq('merchant_id', id)
          .eq('is_available', true)
          .order('name'),
      ]);

      if (merchantRes.error) throw merchantRes.error;
      if (productsRes.error) throw productsRes.error;

      if (!merchantRes.data) {
        setData(null);
      } else {
        setData({
          merchant: merchantRes.data as MerchantDetail,
          products: ((productsRes.data ?? []) as Product[]).map((p) => ({
            ...p,
            price: Number(p.price),
          })),
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'No se pudo cargar el catalogo.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const groupedSections = useMemo(() => {
    const items = data?.products ?? [];
    const q = search.trim().toLowerCase();
    const filtered = q
      ? items.filter(
          (p: Product) =>
            p.name.toLowerCase().includes(q) ||
            (p.description ?? '').toLowerCase().includes(q),
        )
      : items;

    const map = new Map<string, Product[]>();
    for (const item of filtered) {
      const sectionName =
        item.section && item.section.trim().length > 0
          ? item.section.trim()
          : 'Catalogo';
      const list = map.get(sectionName) ?? [];
      list.push(item);
      map.set(sectionName, list);
    }

    return Array.from(map.entries()).map(([title, products]) => ({
      title,
      products,
    }));
  }, [data?.products, search]);

  if (loading && !data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  if (errorMsg) {
    return (
      <View style={styles.screen}>
        <View style={[styles.banner, { backgroundColor: theme.dangerBg }]}>
          <Text style={[styles.bannerText, { color: theme.danger }]}>
            {errorMsg}
          </Text>
        </View>
      </View>
    );
  }

  if (!data) {
    return (
      <View style={styles.screen}>
        <View style={[styles.banner, { backgroundColor: theme.dangerBg }]}>
          <Text style={[styles.bannerText, { color: theme.danger }]}>
            No se encontro el comercio solicitado.
          </Text>
        </View>
      </View>
    );
  }

  const { merchant, products } = data;
  const sameMerchant = cart.merchantId === merchant.id;
  const lines = sameMerchant ? cart.lines : [];
  const itemCount = lines.reduce(
    (acc: number, l: any) => acc + Number(l.quantity ?? 1),
    0,
  );
  const subtotal = lines.reduce(
    (acc: number, l: any) => acc + Number(l.price ?? 0) * Number(l.quantity ?? 1),
    0,
  );

  const quantityOf = (productId: string) => {
    if (!sameMerchant) return 0;
    const found = lines.find((l: any) => l.productId === productId);
    return found ? Number(found.quantity ?? 1) : 0;
  };

  const add = (p: Product) => {
    dispatch({
      type: 'add',
      merchantId: merchant.id,
      merchantName: merchant.name,
      product: {
        id: p.id,
        name: p.name,
        price: p.price,
      },
    });
  };

  return (
    <Animated.ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={loadCatalog} tintColor={theme.primary} colors={[theme.primary]} />
      }
    >
      <Stack.Screen options={{ title: merchant.name }} />

      <View style={styles.headerCard}>
        {merchant.banner_url ? (
          <Image source={{ uri: merchant.banner_url }} style={styles.headerBanner} resizeMode="cover" accessibilityIgnoresInvertColors />
        ) : null}
        <View style={styles.headerTopRow}>
          <View style={styles.headerLogo}>
            {merchant.logo_url ? (
              <Image source={{ uri: merchant.logo_url }} style={styles.headerLogoImg} resizeMode="cover" />
            ) : (
              <Text style={styles.productPlaceholderText}>{(merchant.name.trim()[0] || 'C').toUpperCase()}</Text>
            )}
          </View>
          <View style={styles.headerTextCol}>
            <Text style={styles.title}>{merchant.name}</Text>
            {merchant.visual_reference ? (
              <Text style={styles.headerSub}>{merchant.visual_reference}</Text>
            ) : null}
          </View>
          <View
            style={[
              styles.badge,
              { backgroundColor: merchant.is_open ? theme.okBg : theme.warnBg },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                { color: merchant.is_open ? theme.ok : theme.warn },
              ]}
            >
              {merchant.is_open ? 'Abierto' : 'Cerrado'}
            </Text>
          </View>
        </View>
      </View>

      {!merchant.is_open ? (
        <View style={[styles.banner, { backgroundColor: theme.warnBg }]}>
          <Text style={[styles.bannerText, { color: theme.warn }]}>
            Ahora esta cerrado. Podes mirar los productos.
          </Text>
        </View>
      ) : null}

      <View style={styles.searchBox}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Buscar en el catalogo..."
          placeholderTextColor={theme.muted}
          style={styles.searchInput}
        />
        {search.length > 0 ? (
          <Pressable
            onPress={() => setSearch('')}
            style={styles.clearBtn}
            accessibilityRole="button"
          >
            <Text style={styles.clearBtnText}>Limpiar</Text>
          </Pressable>
        ) : null}
      </View>

      {products.length === 0 ? (
        <Text style={styles.muted}>No hay productos disponibles.</Text>
      ) : groupedSections.length === 0 ? (
        <Text style={styles.muted}>
          No se encontraron productos con "{search}".
        </Text>
      ) : (
        groupedSections.map((section) => (
          <View key={section.title} style={styles.sectionBlock}>
            <View style={styles.sectionHeader}>
              <Text style={styles.subtitle}>{section.title}</Text>
              <Text style={styles.muted}>{section.products.length}</Text>
            </View>

            <View style={styles.productList}>
              {section.products.map((p: Product) => {
                const qty = quantityOf(p.id);
                return (
                  <FloatingCard key={p.id} tilt={tilt} style={styles.productCard}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${p.name}, ${formatPrice(p.price)}. Ver detalle`}
                      onPress={() => router.push({ pathname: '/producto/[id]', params: { id: p.id } })}
                      style={styles.productRow}
                    >
                      <ProductVisual uri={p.image_url} name={p.name} />
                      <View style={styles.productInfo}>
                        <Text style={styles.productPrice}>
                          {formatPrice(p.price)}
                        </Text>
                        <Text style={styles.productName} numberOfLines={2}>
                          {p.name}
                        </Text>
                        {p.description ? (
                          <Text style={styles.muted} numberOfLines={2}>
                            {p.description}
                          </Text>
                        ) : null}
                        <Text style={styles.moreLink}>Ver detalle ›</Text>
                      </View>
                    </Pressable>

                    <View style={styles.actionsRow}>
                      {qty > 0 ? (
                        <View style={styles.stepperRow}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Quitar un ${p.name}`}
                            disabled={!merchant.is_open}
                            onPress={() =>
                              dispatch({
                                type: 'decrement',
                                productId: p.id,
                              })
                            }
                            style={[
                              styles.stepBtn,
                              !merchant.is_open && styles.disabledBtn,
                            ]}
                          >
                            <Text style={styles.stepBtnText}>-</Text>
                          </Pressable>
                          <Text style={styles.qtyText}>{qty}</Text>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Agregar otro ${p.name}`}
                            disabled={!merchant.is_open}
                            onPress={() => add(p)}
                            style={[
                              styles.stepBtn,
                              !merchant.is_open && styles.disabledBtn,
                            ]}
                          >
                            <Text style={styles.stepBtnText}>+</Text>
                          </Pressable>
                        </View>
                      ) : (
                        <Pressable
                          disabled={!merchant.is_open}
                          onPress={() => add(p)}
                          style={[
                            styles.addBtn,
                            !merchant.is_open && styles.disabledBtn,
                          ]}
                        >
                          <Text style={styles.addBtnText}>Agregar</Text>
                        </Pressable>
                      )}
                    </View>
                  </FloatingCard>
                );
              })}
            </View>
          </View>
        ))
      )}

      {sameMerchant && itemCount > 0 ? (
        <View style={styles.footerCta}>
          <Pressable
            onPress={() => router.push('/checkout')}
            style={styles.checkoutBtn}
          >
            <Text style={styles.checkoutBtnText}>
              Continuar ({itemCount}) · {formatPrice(subtotal)}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.bg,
  },
  content: {
    padding: 16,
    gap: 12,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.bg,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: theme.primaryText,
  },
  headerSub: {
    fontSize: 14,
    color: theme.onPrimaryDarkMuted,
  },
  subtitle: {
    fontSize: 17,
    fontWeight: '700',
    color: theme.primaryDark,
  },
  muted: {
    fontSize: 14,
    color: theme.muted,
  },
  headerCard: {
    overflow: 'hidden',
    backgroundColor: theme.primaryDark,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 18,
  },
  headerBanner: {
    height: 120,
    marginHorizontal: -16,
    marginTop: -18,
    marginBottom: 12,
  },
  headerLogo: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.mintStrong,
    borderWidth: 3,
    borderColor: theme.card,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  headerLogoImg: { width: '100%', height: '100%' },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTextCol: {
    flex: 1,
    gap: 4,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  banner: {
    borderRadius: 12,
    padding: 12,
  },
  bannerText: {
    fontSize: 14,
    fontWeight: '600',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.primary,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: theme.text,
  },
  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  clearBtnText: {
    color: theme.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  sectionBlock: {
    gap: 8,
    marginTop: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  productList: {
    gap: 12,
  },
  productCard: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderTopWidth: 3,
    borderTopColor: theme.accent,
    borderRadius: 14,
    padding: 14,
    gap: 12,
  },
  productRow: {
    gap: 10,
  },
  productImage: {
    width: '100%',
    height: 170,
    borderRadius: 12,
    backgroundColor: theme.mintStrong,
  },
  productPlaceholder: {
    width: '100%',
    height: 170,
    borderRadius: 12,
    backgroundColor: theme.mintStrong,
    borderWidth: 1,
    borderColor: theme.mintStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productPlaceholderText: {
    fontSize: 24,
    fontWeight: '700',
    color: theme.primaryDark,
  },
  productInfo: {
    flex: 1,
    gap: 4,
  },
  productName: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.text,
  },
  productPrice: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.primary,
  },
  moreLink: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.accent,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.mintStrong,
    backgroundColor: theme.mintStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    fontSize: 18,
    fontWeight: '700',
    color: theme.primaryDark,
  },
  qtyText: {
    minWidth: 24,
    textAlign: 'center',
    fontWeight: '700',
    fontSize: 15,
    color: theme.text,
  },
  addBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.primary,
    backgroundColor: theme.primary,
  },
  addBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.primaryText,
  },
  disabledBtn: {
    opacity: 0.45,
  },
  footerCta: {
    marginTop: 8,
    marginBottom: 24,
  },
  checkoutBtn: {
    backgroundColor: theme.primary,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  checkoutBtnText: {
    color: theme.primaryText,
    fontSize: 15,
    fontWeight: '700',
  },
});