import { Tabs } from 'expo-router/js-tabs';
import { BrandTitle, ElfMascot } from '@/components/brand-header';
import { AccountIcon, OrdersIcon, StoreIcon } from '@/components/tab-icons';
import { headerOptions, theme } from '@/theme';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        ...headerOptions,
        // Encabezado de marca: COVERY DELIVERY + duende animado (decorativo,
        // no recibe toques) en la esquina superior derecha.
        headerTitle: () => <BrandTitle />,
        headerTitleAlign: 'left',
        headerRight: () => <ElfMascot />,
        sceneStyle: { backgroundColor: theme.bg },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
        tabBarItemStyle: { borderRadius: 14, marginHorizontal: 6, marginVertical: 2 },
        // Pestaña activa: icono y texto blancos sobre verde bosque (9,1:1);
        // inactivas: gris sobre blanco (7,6:1). Mismo icono de línea en ambos.
        tabBarActiveTintColor: theme.primaryText,
        tabBarActiveBackgroundColor: theme.primary,
        tabBarInactiveTintColor: theme.muted,
        tabBarInactiveBackgroundColor: theme.card,
        tabBarStyle: { backgroundColor: theme.card, borderTopColor: theme.border },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Comercios', tabBarIcon: ({ color, size }) => <StoreIcon color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="pedidos"
        options={{ title: 'Mis pedidos', tabBarIcon: ({ color, size }) => <OrdersIcon color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="perfil"
        options={{ title: 'Cuenta', tabBarIcon: ({ color, size }) => <AccountIcon color={color} size={size} /> }}
      />
    </Tabs>
  );
}
