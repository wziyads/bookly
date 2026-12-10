import { Tabs, usePathname } from 'expo-router';

import { BizGate, bizTabs, useBiz, type BizTab } from '@/features/biz/BizGate';
import { t } from '@/i18n';
import type { IconName } from '@/theme/Icon';
import { TabIcon } from '@/theme/motion';
import { useTabBarStyle } from '@/theme/tabBar';
import { useTheme } from '@/theme/tokens';
import { AboveTabs } from '@/theme/ui';

const ICONS: Record<BizTab, IconName> = { calendar: 'calendar', clients: 'people', manage: 'briefcase', more: 'more' };

function BizTabs() {
  const { colors } = useTheme();
  const tabBarStyle = useTabBarStyle();
  const { isOwner } = useBiz();
  const visible = bizTabs(isOwner);
  // The route on screen, so a tab's icon can pop when its tab becomes current (see TabIcon).
  const path = usePathname();
  return (
    <AboveTabs value>
      <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary, tabBarInactiveTintColor: colors.muted, tabBarStyle }}>
        {(['calendar', 'clients', 'manage', 'more'] as const).map((name) => (
          <Tabs.Screen
            key={name}
            name={name}
            options={{
              title: t(`biz.tabs.${name}`),
              href: visible.includes(name) ? undefined : null,
              tabBarIcon: ({ color, focused }) => <TabIcon name={ICONS[name]} color={color} focused={focused} current={path.startsWith(`/${name}`)} />,
            }}
          />
        ))}
      </Tabs>
    </AboveTabs>
  );
}

export default function BusinessLayout() {
  return (
    <BizGate>
      <BizTabs />
    </BizGate>
  );
}
