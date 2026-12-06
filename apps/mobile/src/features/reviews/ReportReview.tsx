import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { REVIEW_REPORT_REASONS, type ReviewReportReason } from '@/data/types';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useBackend } from '@/state/BackendProvider';
import { useReportReview } from '@/state/queries';
import { useRequireAuth } from '@/state/useRequireAuth';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { ErrorText, Txt } from '@/theme/ui';

/**
 * A quiet "report this review" under a review; the four reasons in a dialog; the "sent" line once it is sent. Nothing while the gate
 * is off. Without `author` the review is one's own, and what is reported is the business's reply to it.
 */
export function ReportReview({ reviewId, author, returnTo }: { reviewId: string; author?: string; returnTo: string }) {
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
      await report.mutateAsync({ reviewId, reason });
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
        accessibilityLabel={author === undefined ? t('reviews.reportReply') : t('reviews.reportOf', { author })}
        onPress={() => { if (requireAuth(returnTo)) setOpen(true); }}
        style={{ minHeight: minTouch, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Txt variant="small" muted>{t(author === undefined ? 'reviews.reportReply' : 'reviews.report')}</Txt>
      </Pressable>
      <ConfirmDialog
        visible={open}
        title={t(author === undefined ? 'reviews.reportReplyTitle' : 'reviews.reportTitle')}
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
                accessibilityLabel={t(`reviews.reason.${x}`)}
                accessibilityState={{ selected }}
                onPress={() => { setReason(x); setError(null); }}
                style={{ minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md,
                  borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}>
                {/* The mark, not only the border colour, says which is chosen; a screen reader hears the selected state instead. */}
                <Txt color={colors.primary}>{selected ? '✓' : ' '}</Txt>
                <Txt style={{ flexShrink: 1 }}>{t(`reviews.reason.${x}`)}</Txt>
              </Pressable>
            );
          })}
        </View>
        {error ? <ErrorText text={error} /> : null}
      </ConfirmDialog>
    </>
  );
}
