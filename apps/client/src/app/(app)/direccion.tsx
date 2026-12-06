import { Button, Card, Choice, Field, Muted, Notice, Subtitle } from '@covery/mobile-core/react';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { OsmMap, type LatLng } from '@/components/osm-map';
import {
  ADDRESS_TYPES,
  REFERENCE_MAX,
  composeReference,
  useCheckout,
  type AddressType,
  type DeliveryAddress,
} from '@/lib/checkout-state';
import { theme } from '@/theme';

/** Centro inicial si todavía no hay ubicación: El Bolsón. */
const DEFAULT_CENTER: LatLng = { lat: -41.964, lng: -71.533 };

export default function Direccion() {
  const { address, setAddress } = useCheckout();

  const [point, setPoint] = useState<LatLng>(address ? { lat: address.lat, lng: address.lng } : DEFAULT_CENTER);
  const [accuracy, setAccuracy] = useState<number | null>(address?.accuracy ?? null);
  const [pointConfirmed, setPointConfirmed] = useState(!!address);
  const [type, setType] = useState<AddressType>(address?.type ?? 'HOUSE');
  const [street, setStreet] = useState(address?.street ?? '');
  const [neighborhood, setNeighborhood] = useState(address?.neighborhood ?? '');
  const [building, setBuilding] = useState(address?.building ?? '');
  const [unit, setUnit] = useState(address?.unit ?? '');
  const [accessCode, setAccessCode] = useState(address?.accessCode ?? '');
  const [notes, setNotes] = useState(address?.notes ?? '');
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState<{ text: string; settings?: boolean } | null>(null);
  const [triedSave, setTriedSave] = useState(false);

  const draft: DeliveryAddress = {
    lat: point.lat,
    lng: point.lng,
    accuracy,
    type,
    street,
    neighborhood,
    building,
    unit,
    accessCode,
    notes,
  };
  const reference = composeReference(draft);
  const streetError = street.trim().length < 3 ? 'Escribí la calle y el número (o una referencia).' : undefined;
  const isApartment = type === 'APARTMENT' || type === 'OFFICE';

  async function locateMe() {
    setMessage(null);
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setMessage({
          text: 'Necesitamos tu ubicación para ubicarte en el mapa. También podés mover el mapa a mano.',
          settings: !permission.canAskAgain,
        });
        return;
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        setMessage({ text: 'Activá la ubicación del teléfono y probá de nuevo.' });
        return;
      }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPoint({ lat: fix.coords.latitude, lng: fix.coords.longitude });
      setAccuracy(fix.coords.accuracy ?? null);
      setPointConfirmed(true);
    } catch {
      setMessage({ text: 'No pudimos obtener tu ubicación. Mové el mapa hasta tu puerta.' });
    } finally {
      setLocating(false);
    }
  }

  function save() {
    setTriedSave(true);
    if (streetError) return;
    if (!pointConfirmed) {
      setMessage({ text: 'Mové el mapa o usá tu ubicación para marcar el punto de entrega.' });
      return;
    }
    setAddress(draft);
    router.back();
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Mapa real arriba: el pin marca el punto exacto de entrega */}
        <OsmMap
          center={point}
          onCenterChange={(c) => {
            setPoint(c);
            // Si se movió a mano, la precisión del GPS ya no aplica.
            setAccuracy(null);
            setPointConfirmed(true);
          }}
          height={280}
        />
        <Text style={styles.mapHint}>Arrastrá el mapa hasta que el pin quede en tu puerta.</Text>
        <Button
          label={locating ? 'Buscando…' : '📍 Usar mi ubicación actual'}
          variant="secondary"
          loading={locating}
          onPress={locateMe}
        />
        {accuracy && accuracy > 100 ? (
          <Notice tone="warn">La ubicación es aproximada (±{Math.round(accuracy)} m). Ajustá el pin a mano.</Notice>
        ) : null}
        {message ? <Notice tone="error">{message.text}</Notice> : null}
        {message?.settings ? <Button label="Abrir Ajustes" variant="secondary" onPress={() => void Linking.openSettings()} /> : null}

        <Card>
          <Subtitle>Dirección</Subtitle>
          <Field
            label="Calle y número"
            placeholder="Ej.: Av. San Martín 1234"
            value={street}
            onChangeText={setStreet}
            maxLength={120}
            error={triedSave ? streetError : undefined}
          />
          <Field label="Barrio" placeholder="Ej.: Barrio Usina" value={neighborhood} onChangeText={setNeighborhood} maxLength={80} />
        </Card>

        <Card>
          <Subtitle>Tipo de dirección</Subtitle>
          <Choice options={ADDRESS_TYPES} value={type} onChange={setType} />
          {isApartment ? (
            <Field label="Nombre del edificio" placeholder="Ej.: Torre Lago" value={building} onChangeText={setBuilding} maxLength={60} />
          ) : null}
          <Field
            label={isApartment ? 'Depto / unidad / piso' : 'Unidad o lote (opcional)'}
            placeholder={isApartment ? 'Ej.: 3° B' : 'Ej.: Lote 12'}
            value={unit}
            onChangeText={setUnit}
            maxLength={30}
          />
          <Field
            label="Código de acceso (opcional)"
            placeholder="Portero, portón o timbre"
            value={accessCode}
            onChangeText={setAccessCode}
            maxLength={30}
          />
        </Card>

        <Card>
          <Subtitle>Notas para el repartidor</Subtitle>
          <Field
            label="Referencias de entrega"
            placeholder="Ej.: casa azul con portón verde, al lado del almacén"
            value={notes}
            onChangeText={setNotes}
            maxLength={200}
            multiline
          />
          <Muted>
            El repartidor verá: “{reference}” ({reference.length}/{REFERENCE_MAX})
          </Muted>
        </Card>

        <View style={styles.footer}>
          <Button label="Guardar dirección" onPress={save} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: theme.bg },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  mapHint: { fontSize: 13, color: theme.muted, textAlign: 'center' },
  footer: { marginTop: 4 },
});
