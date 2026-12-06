import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import type { MyWaiting } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { listText } from '@/i18n/listText';
import { dualDate } from '@/lib/dates';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useStopWaiting } from '@/state/queries';
import { minTouch, space, useTheme } from '@/theme/tokens';
import { Button, Card, ErrorText, Txt } from '@/theme/ui';

/** One day the customer waits for: it opens that day's times; stopping removes it. "Waiting" and "a time opened" are told apart in words. */
function WaitingCard({ w }: { w: MyWaiting }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const stop = useStopWaiting();
  const open = () => router.push(`/waiting/${w.id}`);
  const business = localName(w.businessNameAr, w.businessNameEn, lang);
  const day = dualDate(w.day, lang, hijriFirst);
  // Once told there is nothing left to stop: the card is only taken away.
  const stopLabel = t(w.told ? 'waiting.remove' : 'waiting.stop');
  return (
    <Card>
      <Pressable accessibilityRole="button" onPress={open} style={{ minHeight: minTouch, justifyContent: 'center', gap: 2 }}>
        <Txt variant="heading">{business}</Txt>
        <Txt>{localName(w.serviceNameAr, w.serviceNameEn, lang)}</Txt>
        {w.staffName ? <Txt muted>{w.staffName}</Txt> : null}
        <Txt variant="small" muted>{day}</Txt>
        <Txt variant="small" color={w.told ? colors.primary : colors.muted} style={{ fontWeight: '600' }}>{t(w.told ? 'waiting.opened' : 'waiting.waiting')}</Txt>
      </Pressable>
      {w.told ? <Button label={t('waiting.choose')} accessibilityLabel={listText([t('waiting.choose'), business, day])} onPress={open} /> : null}
      <Button label={stopLabel} accessibilityLabel={listText([stopLabel, business, day])} variant="secondary" loading={stop.isPending}
        onPress={() => stop.mutate(w.id)} />
      {stop.error ? <ErrorText text={errorText(stop.error)} /> : null}
    </Card>
  );
}

/**
 * Above the upcoming bookings: a heading and a card for each day waited for, then a heading for the bookings under them, which would
 * otherwise read as days waited for too. The caller shows it only when there are some.
 */
export function WaitingDays({ rows, bookingsBelow }: { rows: MyWaiting[]; bookingsBelow: boolean }) {
  return (
    <View style={{ gap: space.md }}>
      <Txt variant="heading" heading>{t('waiting.heading')}</Txt>
      {rows.map((w) => <WaitingCard key={w.id} w={w} />)}
      {bookingsBelow ? <Txt variant="heading" heading style={{ marginTop: space.sm }}>{t('waiting.bookings')}</Txt> : null}
    </View>
  );
}
