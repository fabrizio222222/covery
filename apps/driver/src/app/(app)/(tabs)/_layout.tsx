import { colors } from '@covery/mobile-core/react';
import { Tabs } from 'expo-router/js-tabs';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarIcon: () => null,
        tabBarLabelStyle: { fontSize: 15 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Inicio' }} />
      <Tabs.Screen name="disponibles" options={{ title: 'Pedidos' }} />
      <Tabs.Screen name="historial" options={{ title: 'Historial' }} />
      <Tabs.Screen name="perfil" options={{ title: 'Cuenta' }} />
    </Tabs>
  );
}
