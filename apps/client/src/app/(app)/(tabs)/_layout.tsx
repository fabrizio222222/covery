import { Tabs } from 'expo-router/js-tabs';
import { colors } from '@covery/mobile-core/react';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarIcon: () => null,
        tabBarLabelStyle: { fontSize: 15 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Comercios' }} />
      <Tabs.Screen name="pedidos" options={{ title: 'Mis pedidos' }} />
      <Tabs.Screen name="perfil" options={{ title: 'Cuenta' }} />
    </Tabs>
  );
}
