import { formatMoney, MAX_QUANTITY } from '@covery/mobile-core';
import { uuid } from '@covery/shared';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FloatingCard, useScrollTilt } from '@/components/floating-card';
import { useCart } from '@/lib/cart';
import { supabase } from '@/lib/supabase';
import { theme } from '@/theme';

interface ProductDetail {
  id: string;
  name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  merchant_id: string;
}

interface MerchantSummary {
  id: string;
  name: string;
  is_open: boolean;
  prep_time_minutes: number;
}

export default function Producto() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = uuid.safeParse(rawId).success ? rawId : null;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { cart, dispatch } = useCart();
  const { tilt, onScroll } = useScrollTilt();

  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [merchant, setMerchant] = useState<MerchantSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);

  const load = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      // Mismas reglas que el catálogo: RLS solo devuelve productos disponibles
      // de comercios públicos.
      const { data, error } = await supabase
        .from('products')
        .select('id, name, description, price, image_url, merchant_id')
        .eq('id', id)
        .eq('is_available', true)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        setProduct(null);
        return;
      }
      const p = { ...(data as ProductDetail), price: Number((data as ProductDetail).price) };
      const m = await supabase
        .from('merchants_public')
        .select('id, name, is_open, prep_time_minutes')
        .eq('id', p.merchant_id)
        .maybeSingle();
      if (m.error) throw m.error;
      setProduct(p);
      setMerchant((m.data as MerchantSummary | null) ?? null);
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'No se pudo cargar el producto.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }
  if (errorMsg || !product || !merchant) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{errorMsg ?? 'Este producto ya no está disponible.'}</Text>
      </View>
    );
  }

  const inCart = cart.merchantId === merchant.id ? (cart.lines.find((l) => l.productId === product.id)?.quantity ?? 0) : 0;
  const maxQuantity = Math.max(1, MAX_QUANTITY - inCart);
  const replacesCart = !!cart.merchantId && cart.merchantId !== merchant.id && cart.lines.length > 0;

  function addToCart() {
    if (!product || !merchant) return;
    // El carrito suma de a uno (misma lógica que en el catálogo).
    for (let i = 0; i < quantity; i++) {
      dispatch({
        type: 'add',
        merchantId: merchant.id,
        merchantName: merchant.name,
        product: { id: product.id, name: product.name, price: product.price },
      });
    }
    router.back();
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: merchant.name }} />
      <Animated.ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingBottom: 140 + insets.bottom }]}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        <FloatingCard tilt={tilt} style={styles.card}>
          {/* Foto grande arriba */}
          <View style={styles.photo}>
            {product.image_url ? (
              <Image source={{ uri: product.image_url }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel={product.name} />
            ) : (
              <Text style={styles.photoInitial}>{(product.name.trim()[0] ?? 'P').toUpperCase()}</Text>
            )}
          </View>

          <View style={styles.body}>
            {/* Etiquetas */}
            <View style={styles.tags}>
              <View style={[styles.tag, { backgroundColor: merchant.is_open ? theme.okBg : theme.warnBg }]}>
                <Text style={[styles.tagText, { color: merchant.is_open ? theme.ok : theme.warn }]}>
                  {merchant.is_open ? 'Disponible ahora' : 'Comercio cerrado'}
                </Text>
              </View>
              <View style={styles.tag}>
                <Text style={styles.tagText}>⏱ {merchant.prep_time_minutes} min</Text>
              </View>
              {inCart > 0 ? (
                <View style={styles.tag}>
                  <Text style={styles.tagText}>🛍 {inCart} en tu carrito</Text>
                </View>
              ) : null}
            </View>

            <Text style={styles.price}>{formatMoney(product.price)}</Text>
            <Text style={styles.name} accessibilityRole="header">
              {product.name}
            </Text>
            <Text style={styles.merchantName}>{merchant.name}</Text>

            <View style={styles.divider} />
            <Text style={styles.sectionLabel}>Descripción</Text>
            <Text style={styles.description}>{product.description?.trim() || 'Sin descripción.'}</Text>
          </View>
        </FloatingCard>

        {replacesCart ? (
          <View style={styles.notice}>
            <Text style={styles.noticeText}>
              Tu carrito tiene productos de {cart.merchantName}. Si agregás este, se reemplaza el carrito.
            </Text>
          </View>
        ) : null}
      </Animated.ScrollView>

      {/* Cantidad + agregar, fijos abajo */}
      <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quitar uno"
            disabled={quantity <= 1}
            onPress={() => setQuantity((q) => Math.max(1, q - 1))}
            style={[styles.stepBtn, quantity <= 1 && styles.disabled]}
          >
            <Text style={styles.stepText}>−</Text>
          </Pressable>
          <Text style={styles.qty} accessibilityLabel={`Cantidad ${quantity}`}>
            {quantity}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sumar uno"
            disabled={quantity >= maxQuantity}
            onPress={() => setQuantity((q) => Math.min(maxQuantity, q + 1))}
            style={[styles.stepBtn, quantity >= maxQuantity && styles.disabled]}
          >
            <Text style={styles.stepText}>+</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={!merchant.is_open}
          onPress={addToCart}
          style={({ pressed }) => [styles.addBtn, (!merchant.is_open || pressed) && styles.disabled]}
        >
          <Text style={styles.addText}>
            {merchant.is_open ? `Agregar · ${formatMoney(product.price * quantity)}` : 'Cerrado'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  content: { padding: 16, gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: theme.bg },
  errorText: { fontSize: 15, color: theme.danger, textAlign: 'center' },

  card: { backgroundColor: theme.card, borderRadius: 20, borderWidth: 1, borderColor: theme.border, overflow: 'hidden' },
  photo: { height: 280, backgroundColor: theme.mintStrong, alignItems: 'center', justifyContent: 'center' },
  photoInitial: { fontSize: 72, fontWeight: '800', color: theme.primaryDark },
  body: { padding: 16, gap: 6 },

  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  tag: { backgroundColor: theme.mintStrong, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  tagText: { fontSize: 12, fontWeight: '700', color: theme.primaryDark },

  price: { fontSize: 26, fontWeight: '800', color: theme.primary },
  name: { fontSize: 22, fontWeight: '800', color: theme.text },
  merchantName: { fontSize: 14, color: theme.muted },
  divider: { height: 1, backgroundColor: theme.border, marginVertical: 8 },
  sectionLabel: { fontSize: 13, fontWeight: '800', color: theme.accent, textTransform: 'uppercase', letterSpacing: 0.5 },
  description: { fontSize: 16, lineHeight: 23, color: theme.text },

  notice: { backgroundColor: theme.warnBg, borderRadius: 12, padding: 12 },
  noticeText: { color: theme.warn, fontSize: 14, fontWeight: '600' },

  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: theme.card,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.mintStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 22, fontWeight: '800', color: theme.primaryDark },
  qty: { minWidth: 28, textAlign: 'center', fontSize: 18, fontWeight: '800', color: theme.text },
  addBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: theme.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  addText: { color: theme.primaryText, fontSize: 16, fontWeight: '800' },
  disabled: { opacity: 0.45 },
});
