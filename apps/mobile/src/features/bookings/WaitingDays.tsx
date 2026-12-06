import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import type { MyWaiting } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { dualDate } from '@/lib/dates';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useStopWaiting } from '@/state/queries';
import { minTouch, space, useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

/** One day the customer waits for: it opens that day's times; stopping removes it. "Waiting" and "a time opened" are told apart in words. */
function WaitingCard({ w }: { w: MyWaiting }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const stop = useStopWaiting();
  const business = localName(w.businessNameAr, w.businessNameEn, lang);
  const day = dualDate(w.day, lang, hijriFirst);
  return (
    <Card>
      <Pressable accessibilityRole="button" onPress={() => router.push(`/waiting/${w.id}`)} style={{ minHeight: minTouch, justifyContent: 'center', gap: 2 }}>
        <Txt variant="heading">{business}</Txt>
        <Txt>{localName(w.serviceNameAr, w.serviceNameEn, lang)}</Txt>
        {w.staffName ? <Txt muted>{w.staffName}</Txt> : null}
        <Txt variant="small" muted>{day}</Txt>
        <Txt variant="small" color={w.told ? colors.primary : colors.muted} style={{ fontWeight: '600' }}>{t(w.told ? 'waiting.opened' : 'waiting.waiting')}</Txt>
      </Pressable>
      <Button label={t('waiting.stop')} accessibilityLabel={`${t('waiting.stop')}، ${business}، ${day}`} variant="secondary" loading={stop.isPending}
        onPress={() => stop.mutate(w.id)} />
    </Card>
  );
}

/** Above the upcoming bookings: a heading and a card for each day waited for. The caller shows it only when there are some. */
export function WaitingDays({ rows }: { rows: MyWaiting[] }) {
  return (
    <View style={{ gap: space.md }}>
      <Txt variant="heading" heading>{t('waiting.heading')}</Txt>
      {rows.map((w) => <WaitingCard key={w.id} w={w} />)}
    </View>
  );
}
