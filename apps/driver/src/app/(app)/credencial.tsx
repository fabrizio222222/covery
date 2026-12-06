import { Loading, Muted, Notice, Screen } from '@covery/mobile-core/react';
import { StyleSheet, Text, View } from 'react-native';
import { useDriver } from '@/lib/driver';
import { useDriverDetails, VEHICLE_LABEL } from '@/lib/driver-details';
import { theme } from '@/theme';

/**
 * Credencial digital del repartidor: solo datos reales de la base (perfil,
 * alta, zona, vehículo y estado). No es un documento oficial.
 */
export default function Credencial() {
  const { driver, online } = useDriver();
  const { details, loading, error } = useDriverDetails();

  if (loading) return <Loading />;

  return (
    <Screen>
      {error ? <Notice tone="warn">Algunos datos no se pudieron cargar. Deslizá para actualizar más tarde.</Notice> : null}
      <View style={styles.card} accessible accessibilityLabel={`Credencial de repartidor de ${details.fullName}`}>
        <View style={styles.top}>
          <Text style={styles.brand}>covery</Text>
          <Text style={styles.kind}>REPARTIDOR</Text>
        </View>
        <View style={styles.identity}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{details.initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{details.fullName}</Text>
            <Text style={styles.status}>
              {driver.status === 'approved' ? '✓ Aprobado' : driver.status} · {online ? 'Conectado' : 'Desconectado'}
            </Text>
          </View>
        </View>
        <View style={styles.grid}>
          <Field label={details.username ? 'Usuario' : 'Email'} value={details.username ?? details.email ?? '—'} />
          <Field label="Vehículo" value={VEHICLE_LABEL[driver.vehicle_type]} />
          <Field label="Zona" value={details.zoneName ?? '—'} />
          <Field label="Alta" value={details.since ? new Date(details.since).toLocaleDateString('es-AR') : '—'} />
          <Field label="N.º de repartidor" value={driver.id.slice(0, 8).toUpperCase()} mono />
        </View>
      </View>
      <Muted>
        Mostrala si un comercio o un cliente te la pide. Son los datos con los que estás registrado en COVERY; no reemplaza tu
        documentación personal ni la del vehículo.
      </Muted>
    </Screen>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={[styles.fieldValue, mono && { fontVariant: ['tabular-nums'], letterSpacing: 1 }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: theme.primaryDark, borderRadius: 22, padding: 20, gap: 18 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { color: theme.brandAccent, fontSize: 24, fontWeight: '900', fontStyle: 'italic' },
  kind: { color: theme.onPrimaryDarkMuted, fontSize: 12, fontWeight: '900', letterSpacing: 2 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.mintStrong,
    borderWidth: 3,
    borderColor: theme.brandAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 26, fontWeight: '900', color: theme.primaryDark },
  name: { color: theme.primaryText, fontSize: 22, fontWeight: '900' },
  status: { color: theme.brandAccent, fontSize: 14, fontWeight: '800', marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  field: { width: '50%', paddingRight: 8 },
  fieldLabel: { color: theme.onPrimaryDarkMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  fieldValue: { color: theme.primaryText, fontSize: 16, fontWeight: '800' },
});
