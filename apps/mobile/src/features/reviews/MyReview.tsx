import { useState } from 'react';
import { View } from 'react-native';

import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { useBackend } from '@/state/BackendProvider';
import { useDeleteMyReview, useMyReview } from '@/state/queries';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { radius, space, useTheme } from '@/theme/tokens';
import { Button, Card, ErrorText, Txt } from '@/theme/ui';

import { stars } from './format';

/**
 * The customer's own review of a visit, where the rating form would be: the stars, the text, the business's reply, and a
 * delete behind a confirmation. A review the admins hid shows the hidden line and no button. Nothing while the gate is off.
 */
export function MyReview({ bookingId, endsAt }: { bookingId: string; endsAt: string }) {
  const { colors } = useTheme();
  const { status } = useAuth();
  const now = useClock();
  const enabled = useBackend().capabilities.reviewReports && status === 'ready';
  const mine = useMyReview(bookingId, enabled);
  const del = useDeleteMyReview();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = mine.data;
  if (!enabled || !r) return null;

  // As the server: a visit can be rated again only while its 30 days last.
  const canRetry = now().getTime() - Date.parse(endsAt) <= 30 * 86_400_000;
  const remove = async () => {
    setError(null);
    try {
      await del.mutateAsync(r.id);
      setConfirm(false);
    } catch (e) {
      setConfirm(false);
      setError(errorText(e));
    }
  };

  return (
    <Card>
      <Txt variant="heading">{t('reviews.mineTitle')}</Txt>
      <Txt color={colors.gold} accessibilityLabel={t('reviews.starOf', { n: String(r.rating) })}>{stars(r.rating)}</Txt>
      {r.body ? <Txt>{r.body}</Txt> : null}
      {r.reply ? (
        <View style={{ gap: 2, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.bg }}>
          <Txt variant="small" color={colors.primary}>{t('reviews.reply')}</Txt>
          <Txt variant="small">{r.reply}</Txt>
        </View>
      ) : null}
      {r.hidden ? <Txt variant="small" color={colors.accent}>{t('reviews.hiddenMine')}</Txt> : null}
      {error ? <ErrorText text={error} /> : null}
      {r.hidden ? null : <Button label={t('reviews.deleteMine')} variant="secondary" onPress={() => setConfirm(true)} />}
      <ConfirmDialog
        visible={confirm}
        title={t('reviews.deleteTitle')}
        confirmLabel={t('reviews.deleteMine')}
        cancelLabel={t('reviews.deleteKeep')}
        destructive
        loading={del.isPending}
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(false)}>
        <Txt>{t('reviews.deleteBody')}</Txt>
        {canRetry ? <Txt>{t('reviews.deleteBodyRetry')}</Txt> : null}
      </ConfirmDialog>
    </Card>
  );
}
