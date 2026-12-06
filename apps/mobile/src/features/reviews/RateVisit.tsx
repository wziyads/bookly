import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useReviewableBookings, useSubmitReview } from '@/state/queries';
import { minTouch, space, useTheme } from '@/theme/tokens';
import { Button, Card, ErrorText, Field, Txt } from '@/theme/ui';

import { STAR } from './format';

/** "قيّم زيارتك" on a booking that can be rated now: five stars, an optional comment, send once. */
export function RateVisit({ bookingId }: { bookingId: string }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const { status } = useAuth();
  const { capabilities } = useBackend();
  const reviewable = useReviewableBookings(status === 'ready');
  const submit = useSubmitReview();
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (sent) return <Card><Txt color={colors.primary}>{t('reviews.thanks')}</Txt></Card>;
  if (!reviewable.data?.includes(bookingId)) return null;

  const send = async () => {
    if (rating < 1) { setError(t('reviews.pickStars')); return; }
    setError(null);
    try {
      await submit.mutateAsync({ bookingId, rating, body: body.trim() });
      setSent(true);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Card>
      <Txt variant="heading">{t('reviews.rateTitle')}</Txt>
      <Txt muted>{t('reviews.rateHint')}</Txt>
      <View style={{ flexDirection: 'row', gap: space.xs }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            accessibilityRole="button"
            accessibilityLabel={t('reviews.starOf', { n: localDigits(String(n), lang) })}
            accessibilityState={{ selected: n === rating }}
            onPress={() => { setRating(n); setError(null); }}
            hitSlop={4}
            style={{ minWidth: minTouch, minHeight: minTouch, alignItems: 'center', justifyContent: 'center' }}>
            <Txt variant="title" color={n <= rating ? colors.gold : colors.border}>{STAR}</Txt>
          </Pressable>
        ))}
      </View>
      <Field label={t('reviews.comment')} value={body} onChangeText={setBody} maxLength={500} multiline />
      {capabilities.reviewReports ? <Txt variant="small" muted>{t('reviews.rule')}</Txt> : null}
      {error ? <ErrorText text={error} /> : null}
      <Button label={t('reviews.send')} loading={submit.isPending} onPress={() => void send()} />
    </Card>
  );
}
