import { formatMoney } from '@covery/mobile-core';
import { Card, Muted, Screen } from '@covery/mobile-core/react';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useDriver } from '@/lib/driver';
import { theme } from '@/theme';

/**
 * Centro de ayuda: preguntas frecuentes escritas a partir de las reglas
 * reales de la app y la base (RPC y migraciones). No incluye teléfonos ni
 * emails de soporte porque el proyecto no tiene ninguno cargado.
 */
export default function Ayuda() {
  const { driver } = useDriver();
  const limit = formatMoney(driver.cash_limit);

  const faqs: { q: string; a: string }[] = [
    {
      q: '¿Cómo empiezo a recibir pedidos?',
      a: 'En Inicio, deslizá "Deslizá para conectarte". Te pedimos permiso de ubicación: mientras estés conectado, COVERY la usa para asignarte pedidos de tu zona y mostrarle al cliente dónde está su pedido.',
    },
    {
      q: '¿Por qué tengo que dejar la app abierta?',
      a: 'Por ahora la ubicación se envía solo con la app en pantalla. Si la cerrás o bloqueás el teléfono, dejás de enviarla aunque figures conectado.',
    },
    {
      q: '¿Cómo tomo un pedido?',
      a: 'Conectado, tocá "Pedidos disponibles en tu zona" y elegí "Tomar pedido". La dirección completa del cliente aparece recién al tomarlo, y deja de estar visible cuando termina la entrega.',
    },
    {
      q: '¿Qué es el código de 4 dígitos?',
      a: 'Cuando tomás el pedido, el cliente ve un código en su app. Al entregar, pedíselo y cargalo en "Entrega en curso": sin validarlo no se puede marcar el pedido como entregado. Después de 5 códigos incorrectos se bloquea y hay que pedir ayuda a la administración.',
    },
    {
      q: '¿Cómo funciona el efectivo?',
      a: `En los pedidos en efectivo cobrás el total y se suma a tu efectivo en mano. El límite es ${limit}: al llegarle no podés tomar pedidos en efectivo hasta rendir. Los pedidos con Mercado Pago ya están pagados: no cobres nada.`,
    },
    {
      q: '¿Cómo rindo el efectivo?',
      a: 'Entregás el efectivo a la administración de COVERY y ellos registran la rendición en el sistema. Al registrarse, se descuenta de tu efectivo en mano y la ves en tu Billetera.',
    },
    {
      q: '¿Qué muestra la Billetera?',
      a: 'Las tarifas de envío de tus entregas del mes y por día, lo que cobraste en efectivo, lo que rendiste y tu efectivo en mano frente al límite. El sistema todavía no registra qué parte de cada envío te corresponde: consultalo con la administración.',
    },
    {
      q: '¿Cómo cambio mi vehículo o mi zona?',
      a: 'Los aprueba la administración y no se pueden cambiar desde la app. Pedí el cambio a la administración de COVERY.',
    },
    {
      q: 'Olvidé mi contraseña',
      a: 'Si ingresás con usuario, la administración puede asignarte una contraseña nueva. Si ingresás con email, pedí ayuda a la administración.',
    },
  ];

  return (
    <Screen>
      <View style={styles.hero}>
        <Text style={styles.heroTitle}>Centro de ayuda</Text>
        <Text style={styles.heroSub}>Respuestas rápidas sobre cómo funciona COVERY Repartidor.</Text>
      </View>
      {faqs.map((f) => (
        <Faq key={f.q} {...f} />
      ))}
      <Card>
        <Text style={styles.contactTitle}>¿Necesitás hablar con alguien?</Text>
        <Muted>
          Contactá a la administración de COVERY por el canal que te indicaron al darte de alta. Si el problema es con un pedido,
          tené a mano el comercio y la hora de la entrega.
        </Muted>
      </Card>
    </Screen>
  );
}

function Faq({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.q}
      >
        <Text style={styles.qText}>{q}</Text>
        <Text style={styles.chevron}>{open ? '▾' : '▸'}</Text>
      </Pressable>
      {open ? <Text style={styles.a}>{a}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: theme.primaryDark, borderRadius: 20, padding: 18, gap: 4 },
  heroTitle: { color: theme.primaryText, fontSize: 22, fontWeight: '900' },
  heroSub: { color: theme.onPrimaryDarkMuted, fontSize: 14 },
  q: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  qText: { flex: 1, fontSize: 16, fontWeight: '800', color: theme.primaryDark },
  chevron: { fontSize: 16, color: theme.muted },
  a: { fontSize: 15, lineHeight: 22, color: theme.text },
  contactTitle: { fontSize: 16, fontWeight: '800', color: theme.text },
});
