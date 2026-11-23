import { Tabs } from 'expo-router';

import { BizGate, bizTabs, useBiz, type BizTab } from '@/features/biz/BizGate';
import { t } from '@/i18n';
import { Icon, type IconName } from '@/theme/Icon';
import { useTheme } from '@/theme/tokens';

const ICONS: Record<BizTab, IconName> = { calendar: 'calendar', clients: 'people', manage: 'briefcase', more: 'more' };

function BizTabs() {
  const { colors } = useTheme();
  const { isOwner } = useBiz();
  const visible = bizTabs(isOwner);
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary, tabBarInactiveTintColor: colors.muted, tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border } }}>
      {(['calendar', 'clients', 'manage', 'more'] as const).map((name) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: t(`biz.tabs.${name}`),
            href: visible.includes(name) ? undefined : null,
            tabBarIcon: ({ color }) => <Icon name={ICONS[name]} color={color} />,
          }}
        />
      ))}
    </Tabs>
  );
}

export default function BusinessLayout() {
  return (
    <BizGate>
      <BizTabs />
    </BizGate>
  );
}
