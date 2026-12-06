import { Button, Card, Muted, Screen, Subtitle, useSession } from '@covery/mobile-core/react';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { useDriver } from '@/lib/driver';
import { useDriverDetails } from '@/lib/driver-details';
import { unregisterPush, usePush } from '@/lib/push';
import { theme } from '@/theme';

type PermissionState = 'granted' | 'denied' | 'undetermined' | 'services_off' | 'loading';

const PERMISSION_TEXT: Record<PermissionState, { label: string; tone: 'ok' | 'warn' | 'muted' }> = {
  granted: { label: 'Permitida mientras usás la app', tone: 'ok' },
  denied: { label: 'Bloqueada: no podés conectarte', tone: 'warn' },
  undetermined: { label: 'Todavía no la pediste', tone: 'muted' },
  services_off: { label: 'El GPS del teléfono está apagado', tone: 'warn' },
  loading: { label: 'Revisando…', tone: 'muted' },
};

const PUSH_TEXT: Record<ReturnType<typeof usePush>['status']['state'], { label: string; tone: 'ok' | 'warn' | 'muted' }> = {
  checking: { label: 'Revisando…', tone: 'muted' },
  enabled: { label: 'Activadas en este teléfono', tone: 'ok' },
  denied: { label: 'Bloqueadas en Ajustes', tone: 'warn' },
  undetermined: { label: 'Sin activar', tone: 'muted' },
  unsupported: { label: 'No disponibles acá', tone: 'warn' },
  error: { label: 'No se pudieron activar', tone: 'warn' },
};

/**
 * Configuración: estado real del permiso de ubicación (se vuelve a leer al
 * volver de Ajustes), cómo ingresás, versión de la app y cierre de sesión.
 */
export default function Configuracion() {
  const { supabase } = useSession();
  const { online, setOnline } = useDriver();
  const { details } = useDriverDetails();
  const [permission, setPermission] = useState<PermissionState>('loading');
  const [leaving, setLeaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        const services = await Location.hasServicesEnabledAsync();
        const perm = await Location.getForegroundPermissionsAsync();
        if (!active) return;
        setPermission(!services ? 'services_off' : perm.status === 'granted' ? 'granted' : perm.status === 'denied' ? 'denied' : 'undetermined');
      })();
      return () => {
        active = false;
      };
    }, []),
  );

  const signOut = () =>
    Alert.alert('Cerrar sesión', online ? 'Te vamos a desconectar y cerrar la sesión.' : '¿Querés cerrar la sesión?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Cerrar sesión',
        style: 'destructive',
        onPress: async () => {
          setLeaving(true);
          if (online) await setOnline(false);
          await unregisterPush(supabase);
          await supabase.auth.signOut({ scope: 'local' });
        },
      },
    ]);

  const p = PERMISSION_TEXT[permission];
  const push = usePush();
  const pushText = PUSH_TEXT[push.status.state];

  return (
    <Screen>
      <Card>
        <Subtitle>Notificaciones de pedidos</Subtitle>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Estado</Text>
          <Text style={[styles.rowValue, pushText.tone === 'ok' ? styles.ok : pushText.tone === 'warn' ? styles.warn : styles.mutedText]}>
            {pushText.label}
          </Text>
        </View>
        {push.status.state === 'unsupported' || push.status.state === 'error' ? <Muted>{push.status.reason}</Muted> : null}
        <Muted>
          Te avisamos cuando hay un pedido listo para retirar en tu zona (si estás conectado y libre), cuando te asignan un
          pedido y si se cancela el que estás llevando.
        </Muted>
        {push.status.state === 'denied' ? (
          <Button label="Permitir en Ajustes" variant="secondary" onPress={() => void Linking.openSettings()} />
        ) : push.status.state === 'undetermined' || push.status.state === 'error' ? (
          <Button label="Activar notificaciones" variant="secondary" onPress={() => void push.enable()} />
        ) : null}
      </Card>

      <Card>
        <Subtitle>Ubicación</Subtitle>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Permiso</Text>
          <Text style={[styles.rowValue, p.tone === 'ok' ? styles.ok : p.tone === 'warn' ? styles.warn : styles.mutedText]}>
            {p.label}
          </Text>
        </View>
        <Muted>
          COVERY usa tu ubicación solo mientras estás conectado y con la app abierta. No pedimos ubicación en segundo plano.
        </Muted>
        <Button label="Abrir Ajustes del teléfono" variant="secondary" onPress={() => void Linking.openSettings()} />
      </Card>

      <Card>
        <Subtitle>Cuenta</Subtitle>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Ingresás con</Text>
          <Text style={styles.rowValue}>{details.username ? `usuario ${details.username}` : (details.email ?? '—')}</Text>
        </View>
        <Button label="Editar mi perfil" variant="secondary" onPress={() => router.push('/perfil')} />
      </Card>

      <Card>
        <Subtitle>Mapa</Subtitle>
        <Muted>
          Mapa libre de OpenStreetMap (estilo Humanitarian de OSM France), sin claves ni costo. "Cómo llegar" abre la app de
          mapas de tu teléfono.
        </Muted>
        <Button
          label="© Colaboradores de OpenStreetMap"
          variant="secondary"
          onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}
        />
      </Card>

      <Card>
        <Subtitle>Aplicación</Subtitle>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Versión</Text>
          <Text style={styles.rowValue}>{Constants.expoConfig?.version ?? '—'}</Text>
        </View>
      </Card>

      <Button label={leaving ? 'Cerrando sesión…' : 'Cerrar sesión'} variant="danger" onPress={signOut} disabled={leaving} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, alignItems: 'center' },
  rowLabel: { fontSize: 15, color: theme.muted },
  rowValue: { flex: 1, textAlign: 'right', fontSize: 15, fontWeight: '800', color: theme.text },
  ok: { color: theme.ok },
  warn: { color: theme.warn },
  mutedText: { color: theme.muted },
});
