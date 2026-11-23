import { Redirect, Tabs } from 'expo-router';

import { t } from '@/i18n';
import { useMode } from '@/state/mode';
import { Icon } from '@/theme/Icon';
import { useTheme } from '@/theme/tokens';

export default function TabsLayout() {
  const { colors } = useTheme();
  const { ready, mode } = useMode();
  // A cold start in business mode lands here (the root anchor); go to the business tabs.
  if (ready && mode === 'business') return <Redirect href="/calendar" />;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary, tabBarInactiveTintColor: colors.muted, tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border } }}>
      <Tabs.Screen name="index" options={{ title: t('tabs.home'), tabBarIcon: ({ color }) => <Icon name="home" color={color} /> }} />
      <Tabs.Screen name="bookings" options={{ title: t('tabs.bookings'), tabBarIcon: ({ color }) => <Icon name="calendar" color={color} /> }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile'), tabBarIcon: ({ color }) => <Icon name="person" color={color} /> }} />
    </Tabs>
  );
}
