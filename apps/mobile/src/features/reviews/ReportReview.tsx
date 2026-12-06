import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { REVIEW_REPORT_REASONS, type Review, type ReviewReportReason } from '@/data/types';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useBackend } from '@/state/BackendProvider';
import { useReportReview } from '@/state/queries';
import { useRequireAuth } from '@/state/useRequireAuth';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { ErrorText, Txt } from '@/theme/ui';

/** A quiet "report this review" under a review; the four reasons in a dialog; the "sent" line once it is sent. Nothing while the gate is off. */
export function ReportReview({ review, returnTo }: { review: Review; returnTo: string }) {
  const { colors } = useTheme();
  const enabled = useBackend().capabilities.reviewReports;
  const requireAuth = useRequireAuth();
  const report = useReportReview();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReviewReportReason | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  if (!enabled) return null;
  if (sent) return <Txt variant="small" color={colors.primary}>{t('reviews.reportSent')}</Txt>;

  const send = async () => {
    if (!reason) return;
    setError(null);
    try {
      await report.mutateAsync({ reviewId: review.id, reason });
      setSent(true);
      setOpen(false);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const close = () => { setOpen(false); setReason(null); setError(null); };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('reviews.reportOf', { author: review.author })}
        onPress={() => { if (requireAuth(returnTo)) setOpen(true); }}
        style={{ minHeight: minTouch, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Txt variant="small" muted>{t('reviews.report')}</Txt>
      </Pressable>
      <ConfirmDialog
        visible={open}
        title={t('reviews.reportTitle')}
        confirmLabel={t('reviews.reportSend')}
        cancelLabel={t('records.cancel')}
        loading={report.isPending}
        confirmDisabled={reason === null}
        onConfirm={() => void send()}
        onCancel={close}>
        <View accessibilityRole="radiogroup" style={{ gap: space.xs }}>
          {REVIEW_REPORT_REASONS.map((x) => {
            const selected = x === reason;
            return (
              <Pressable
                key={x}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => { setReason(x); setError(null); }}
                style={{ minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.md,
                  borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}>
                {/* The mark, not only the border colour, says which is chosen. */}
                <Txt color={colors.primary}>{selected ? '✓' : ' '}</Txt>
                <Txt>{t(`reviews.reason.${x}`)}</Txt>
              </Pressable>
            );
          })}
        </View>
        {error ? <ErrorText text={error} /> : null}
      </ConfirmDialog>
    </>
  );
}
