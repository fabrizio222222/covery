import { cartItemCount, cartSubtotal, formatMoney, friendlyMessage } from '@covery/mobile-core';
import {
  Body,
  Button,
  Card,
  Loading,
  Muted,
  Notice,
  Row,
  Screen,
  Subtitle,
  Title,
  useRemoteData,
  useSession,
} from '@covery/mobile-core/react';
import { uuid } from '@covery/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Alert } from 'react-native';
import { useCart } from '@/lib/cart';

interface Product {
  id: string;
  name: string;
  description: string | null;
  price: number;
}

export default function Comercio() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = uuid.safeParse(rawId).success ? rawId : null;
  const { supabase } = useSession();
  const { cart, dispatch } = useCart();

  const result = useRemoteData(
    async () => {
      if (!id) return null;
      const [merchant, products] = await Promise.all([
        supabase.from('merchants_public').select('id, name, is_open, visual_reference').eq('id', id).maybeSingle(),
        supabase
          .from('products')
          .select('id, name, description, price')
          .eq('merchant_id', id)
          .eq('is_available', true)
          .order('name'),
      ]);
      if (merchant.error) throw merchant.error;
      if (products.error) throw products.error;
      if (!merchant.data) return null;
      return {
        merchant: merchant.data as { id: string; name: string; is_open: boolean; visual_reference: string },
        products: (products.data as Product[]).map((p) => ({ ...p, price: Number(p.price) })),
      };
    },
    { key: id, intervalMs: 60_000 },
  );

  if (result.loading) return <Loading />;
  if (result.error) return <Screen><Notice tone="error">{friendlyMessage(result.error)}</Notice></Screen>;
  if (!result.data) return <Screen><Notice>Este comercio no está disponible.</Notice></Screen>;

  const { merchant, products } = result.data;
  const sameMerchant = cart.merchantId === merchant.id;
  const quantityOf = (productId: string) =>
    sameMerchant ? (cart.lines.find((l) => l.productId === productId)?.quantity ?? 0) : 0;

  function add(product: Product) {
    const doAdd = () =>
      dispatch({ type: 'add', merchantId: merchant.id, merchantName: merchant.name, product });
    if (cart.merchantId && !sameMerchant) {
      Alert.alert('¿Empezar un pedido nuevo?', `Tu carrito tiene productos de ${cart.merchantName}. Se va a vaciar.`, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Vaciar y agregar', style: 'destructive', onPress: doAdd },
      ]);
    } else {
      doAdd();
    }
  }

  return (
    <Screen refreshing={false} onRefresh={result.reload}>
      <Stack.Screen options={{ title: merchant.name }} />
      <Title>{merchant.name}</Title>
      <Muted>{merchant.visual_reference}</Muted>
      {!merchant.is_open ? <Notice tone="warn">Ahora está cerrado. Podés mirar los productos.</Notice> : null}
      {products.length === 0 ? <Muted>No hay productos disponibles.</Muted> : null}
      {products.map((p) => (
        <Card key={p.id}>
          <Subtitle>{p.name}</Subtitle>
          {p.description ? <Muted>{p.description}</Muted> : null}
          <Body>{formatMoney(p.price)}</Body>
          <Row>
            {quantityOf(p.id) > 0 ? (
              <>
                <Button label="−" variant="secondary" onPress={() => dispatch({ type: 'decrement', productId: p.id })} />
                <Body>{quantityOf(p.id)}</Body>
              </>
            ) : null}
            <Button label={quantityOf(p.id) > 0 ? '+' : 'Agregar'} onPress={() => add(p)} disabled={!merchant.is_open} />
          </Row>
        </Card>
      ))}
      {sameMerchant && cartItemCount(cart) > 0 ? (
        <Button
          label={`Continuar (${cartItemCount(cart)}) · ${formatMoney(cartSubtotal(cart))}`}
          onPress={() => router.push('/checkout')}
        />
      ) : null}
    </Screen>
  );
}
