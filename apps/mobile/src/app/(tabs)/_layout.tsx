import { Redirect, Tabs, usePathname } from 'expo-router';

import { t } from '@/i18n';
import { useMode } from '@/state/mode';
import { TabIcon } from '@/theme/motion';
import { useTabBarStyle } from '@/theme/tabBar';
import { useTheme } from '@/theme/tokens';
import { AboveTabs } from '@/theme/ui';

export default function TabsLayout() {
  const { colors } = useTheme();
  const tabBarStyle = useTabBarStyle();
  const { ready, mode } = useMode();
  // The route on screen, so a tab's icon can pop when its tab becomes current (see TabIcon).
  const path = usePathname();
  // A cold start in business mode lands here (the root anchor); go to the business tabs.
  if (ready && mode === 'business') return <Redirect href="/calendar" />;
  return (
    <AboveTabs value>
      <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary, tabBarInactiveTintColor: colors.muted, tabBarStyle }}>
        <Tabs.Screen name="index" options={{ title: t('tabs.home'), tabBarIcon: ({ color, focused }) => <TabIcon name="home" color={color} focused={focused} current={path === '/'} /> }} />
        <Tabs.Screen name="bookings" options={{ title: t('tabs.bookings'), tabBarIcon: ({ color, focused }) => <TabIcon name="calendar" color={color} focused={focused} current={path.startsWith('/bookings')} /> }} />
        <Tabs.Screen name="profile" options={{ title: t('tabs.profile'), tabBarIcon: ({ color, focused }) => <TabIcon name="person" color={color} focused={focused} current={path.startsWith('/profile')} /> }} />
      </Tabs>
    </AboveTabs>
  );
}
