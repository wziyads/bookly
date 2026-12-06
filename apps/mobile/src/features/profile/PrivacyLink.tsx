import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { t } from '@/i18n';
import { minTouch, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

/** The privacy policy, for anyone at any time: the app stores ask for it inside the app, not only while signing up. */
export function PrivacyLink() {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push('/privacy')} style={{ minHeight: minTouch, justifyContent: 'center', alignSelf: 'flex-start' }}>
      <Txt color={colors.primary}>{t('legal.privacyTitle')}</Txt>
    </Pressable>
  );
}
