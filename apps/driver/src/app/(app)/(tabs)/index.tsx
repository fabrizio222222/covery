import { formatMoney, friendlyMessage, ORDER_STATUS_LABEL } from '@covery/mobile-core';
import {
  Badge,
  Body,
  Button,
  Card,
  Muted,
  Notice,
  Screen,
  Subtitle,
  Title,
  useRemoteData,
  useSession,
} from '@covery/mobile-core/react';
import type { OrderStatus } from '@covery/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import { useDriver } from '@/lib/driver';

export default function Inicio() {
  const { supabase } = useSession();
  const { driver, online, locationProblem, setOnline } = useDriver();
  const [message, setMessage] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  const active = useRemoteData(
    async () => {
      const { data, error } = await supabase.rpc('driver_get_active_order');
      if (error) throw error;
      return ((data as { order_id: string; status: OrderStatus; merchant_name: string }[] | null) ?? [])[0] ?? null;
    },
    { intervalMs: 15_000 },
  );

  async function toggle() {
    setMessage(null);
    setToggling(true);
    const error = await setOnline(!online);
    setToggling(false);
    if (error) setMessage(error);
  }

  return (
    <Screen refreshing={false} onRefresh={active.reload}>
      <Title>{online ? 'Estás conectado' : 'Estás desconectado'}</Title>
      <Badge label={online ? 'Recibiendo pedidos' : 'Sin recibir pedidos'} tone={online ? 'ok' : 'info'} />
      {message ? <Notice tone="error">{message}</Notice> : null}
      {message?.includes('Ajustes') ? (
        <Button label="Abrir Ajustes" variant="secondary" onPress={() => void Linking.openSettings()} />
      ) : null}
      {online && locationProblem ? <Notice tone="warn">{locationProblem}</Notice> : null}
      {online ? (
        <Muted>Mantené la app abierta mientras repartís: por ahora la ubicación se envía solo con la app en pantalla.</Muted>
      ) : (
        <Muted>Al conectarte compartimos tu ubicación con COVERY mientras estés conectado.</Muted>
      )}
      <Button
        label={online ? 'Desconectarme' : 'Conectarme'}
        variant={online ? 'secondary' : 'primary'}
        onPress={toggle}
        loading={toggling}
      />

      {active.data ? (
        <Card>
          <Subtitle>Pedido en curso</Subtitle>
          <Body>{active.data.merchant_name}</Body>
          <Badge label={ORDER_STATUS_LABEL[active.data.status]} tone="warn" />
          <Button label="Ver pedido" onPress={() => router.push('/pedido-activo')} />
        </Card>
      ) : active.error ? (
        <Notice tone="error">{friendlyMessage(active.error)}</Notice>
      ) : null}

      <Card>
        <Subtitle>Efectivo</Subtitle>
        <Body>En mano: {formatMoney(driver.cash_on_hand)}</Body>
        <Muted>Límite: {formatMoney(driver.cash_limit)}. Al llegar al límite no podés tomar pedidos en efectivo hasta rendir.</Muted>
      </Card>
    </Screen>
  );
}
