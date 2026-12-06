import { useIsFocused } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, BackHandler, Platform, Pressable, View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import { formatSar } from '@/lib/money';
import { Icon } from '@/theme/Icon';
import { minTouch, space, useTheme } from '@/theme/tokens';
import { Card, Txt } from '@/theme/ui';

/**
 * A booking flow's header: back, "step n of total", the progress bar and the step's title. The steps are one page to the
 * router, so Android's back button would leave the whole booking; here it does the same as the link.
 */
export function StepHeader({ title, n, total, onBack }: { title: string; n: number; total: number; onBack: () => void }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const focused = useIsFocused(); // a page above the booking keeps its own back
  useEffect(() => {
    if (Platform.OS !== 'android' || !focused) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => listener.remove();
  }, [focused, onBack]);
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.md }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('booking.back')}
          onPress={onBack}
          hitSlop={space.sm}
          style={{ minHeight: minTouch, minWidth: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Icon name="chevron-back" color={colors.primary} />
          <Txt color={colors.primary}>{t('booking.back')}</Txt>
        </Pressable>
        <Txt variant="small" muted>
          {t('booking.progress', { n: localDigits(String(n), lang), total: localDigits(String(total), lang) })}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: space.xs }}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i < n - 1 ? colors.primary : i === n - 1 ? colors.gold : colors.border }} />
        ))}
      </View>
      <Txt variant="title" heading>{title}</Txt>
    </View>
  );
}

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

/** A home visit's price: the service, the travel fee and the total (VAT included). */
export function HomePrice({ price, fee, labels }: {
  price: number;
  fee: number;
  labels: { service: string; fee: string; total: string; vat: string };
}) {
  const lang = currentLang();
  const line = (label: string, amount: number) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
      <Txt muted>{label}</Txt>
      <Txt>{formatSar(amount, lang)}</Txt>
    </View>
  );
  return (
    <View style={{ gap: space.xs }}>
      {line(labels.service, price)}
      {line(labels.fee, fee)}
      <Txt variant="small" muted>{labels.total}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm }}>
        <Txt variant="title">{formatSar(price + fee, lang)}</Txt>
        <Txt variant="small" muted>{labels.vat}</Txt>
      </View>
    </View>
  );
}
