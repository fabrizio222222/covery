import { formatMoney } from '@covery/mobile-core';
import { Body, Card, Loading, Muted, Screen, Subtitle } from '@covery/mobile-core/react';
import { StyleSheet, Text, View } from 'react-native';
import { useDriver } from '@/lib/driver';
import { useDriverDetails, VEHICLE_LABEL } from '@/lib/driver-details';
import { theme } from '@/theme';

/**
 * Mi vehículo: lo que la base registra del repartidor (tipo de vehículo y
 * zona, elegidos en la solicitud y aprobados por un admin). La base no guarda
 * patente, marca ni modelo, y no hay forma de cambiar el vehículo desde la
 * app: se pide a la administración.
 */
export default function Vehiculo() {
  const { driver } = useDriver();
  const { details, loading } = useDriverDetails();
  if (loading) return <Loading />;

  return (
    <Screen>
      <View style={styles.hero}>
        <Text style={styles.heroLabel}>Tu vehículo registrado</Text>
        <Text style={styles.heroValue}>{VEHICLE_LABEL[driver.vehicle_type]}</Text>
        <Text style={styles.heroSub}>Zona de trabajo: {details.zoneName ?? '—'}</Text>
      </View>

      <Card>
        <Subtitle>Cómo se usa</Subtitle>
        <Body>Solo recibís pedidos listos para retirar de comercios de tu zona.</Body>
        <Body>
          Los pedidos en efectivo suman a tu efectivo en mano, con un límite de {formatMoney(driver.cash_limit)}. Al llegarle,
          no podés tomar pedidos en efectivo hasta rendir.
        </Body>
      </Card>

      <Card>
        <Subtitle>¿Cambiaste de vehículo o de zona?</Subtitle>
        <Muted>
          El tipo de vehículo y la zona los aprueba la administración de COVERY y no se pueden cambiar desde la app. Pedí el
          cambio a la administración. COVERY no registra patente, marca ni modelo en el sistema.
        </Muted>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: theme.primaryDark, borderRadius: 20, padding: 18, gap: 4 },
  heroLabel: { color: theme.onPrimaryDarkMuted, fontSize: 14, fontWeight: '700' },
  heroValue: { color: theme.primaryText, fontSize: 32, fontWeight: '900' },
  heroSub: { color: theme.onPrimaryDarkMuted, fontSize: 14, fontWeight: '600' },
});
