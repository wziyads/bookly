import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import { space, useTheme } from '@/theme/tokens';
import { Card, Txt } from '@/theme/ui';

/**
 * A message the customer must not miss. Android reads it through the live region; iOS has no live
 * regions, so it is announced when it appears.
 */
export function Notice({ text, tone = 'danger', children }: { text: string; tone?: 'danger' | 'info'; children?: ReactNode }) {
  const { colors } = useTheme();
  const color = tone === 'danger' ? colors.danger : colors.accent;
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
  return (
    <Card style={{ borderColor: color, gap: space.md }}>
      <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite">
        <Txt color={color}>{text}</Txt>
      </View>
      {children}
    </Card>
  );
}

/** "4/80" under a limited field, read out as "4 of 80 characters". */
export function Counter({ count, max }: { count: number; max: number }) {
  const lang = currentLang();
  const values = { count: localDigits(String(count), lang), max: localDigits(String(max), lang) };
  return (
    <Txt variant="small" muted accessibilityLabel={t('booking.counterA11y', values)}>
      {t('booking.counter', values)}
    </Txt>
  );
}
