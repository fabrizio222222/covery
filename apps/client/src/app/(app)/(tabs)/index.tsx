import { friendlyMessage } from '@covery/mobile-core';
import {
  Badge,
  Loading,
  Muted,
  Notice,
  PressableCard,
  Screen,
  Subtitle,
  useRemoteData,
  useSession,
} from '@covery/mobile-core/react';
import type { MerchantCategory } from '@covery/shared';
import { router } from 'expo-router';

interface MerchantRow {
  id: string;
  zone_id: string;
  name: string;
  category: MerchantCategory;
  is_open: boolean;
  prep_time_minutes: number;
}

const CATEGORY_LABEL: Record<MerchantCategory, string> = {
  GASTRONOMY: 'Comidas',
  MARKET: 'Almacén',
  PHARMACY: 'Farmacia',
};

export default function Comercios() {
  const { supabase } = useSession();
  const result = useRemoteData(
    async () => {
      // Vista pública: solo comercios aprobados en zonas activas, sin datos internos.
      const [merchants, zones] = await Promise.all([
        supabase
          .from('merchants_public')
          .select('id, zone_id, name, category, is_open, prep_time_minutes')
          .order('is_open', { ascending: false })
          .order('name'),
        supabase.from('zones').select('id, name').order('name'),
      ]);
      if (merchants.error) throw merchants.error;
      if (zones.error) throw zones.error;
      return { merchants: merchants.data as MerchantRow[], zones: zones.data as { id: string; name: string }[] };
    },
    { intervalMs: 60_000 },
  );

  if (result.loading) return <Loading />;
  if (!result.data) return <Screen><Notice tone="error">{friendlyMessage(result.error)}</Notice></Screen>;

  const { merchants, zones } = result.data;
  return (
    <Screen refreshing={false} onRefresh={result.reload}>
      {merchants.length === 0 ? <Muted>Todavía no hay comercios disponibles.</Muted> : null}
      {zones.map((zone) => {
        const list = merchants.filter((m) => m.zone_id === zone.id);
        if (list.length === 0) return null;
        return [
          <Subtitle key={zone.id}>{zone.name}</Subtitle>,
          ...list.map((m) => (
            <PressableCard
              key={m.id}
              accessibilityLabel={`${m.name}, ${m.is_open ? 'abierto' : 'cerrado'}`}
              onPress={() => router.push({ pathname: '/comercio/[id]', params: { id: m.id } })}
            >
              <Subtitle>{m.name}</Subtitle>
              <Muted>
                {CATEGORY_LABEL[m.category]} · {m.prep_time_minutes} min de preparación
              </Muted>
              <Badge label={m.is_open ? 'Abierto' : 'Cerrado'} tone={m.is_open ? 'ok' : 'info'} />
            </PressableCard>
          )),
        ];
      })}
    </Screen>
  );
}
