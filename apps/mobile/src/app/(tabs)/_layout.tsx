import { Redirect, Tabs } from 'expo-router';

import { t } from '@/i18n';
import { useMode } from '@/state/mode';
import { TabIcon } from '@/theme/motion';
import { useTheme } from '@/theme/tokens';

export default function TabsLayout() {
  const { colors } = useTheme();
  const { ready, mode } = useMode();
  // A cold start in business mode lands here (the root anchor); go to the business tabs.
  if (ready && mode === 'business') return <Redirect href="/calendar" />;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary, tabBarInactiveTintColor: colors.muted, tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border } }}>
      <Tabs.Screen name="index" options={{ title: t('tabs.home'), tabBarIcon: ({ color, focused }) => <TabIcon name="home" color={color} focused={focused} /> }} />
      <Tabs.Screen name="bookings" options={{ title: t('tabs.bookings'), tabBarIcon: ({ color, focused }) => <TabIcon name="calendar" color={color} focused={focused} /> }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile'), tabBarIcon: ({ color, focused }) => <TabIcon name="person" color={color} focused={focused} /> }} />
    </Tabs>
  );
}
