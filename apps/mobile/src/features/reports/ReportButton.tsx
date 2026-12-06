import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useRequireAuth } from '@/state/useRequireAuth';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { ErrorText, Txt } from '@/theme/ui';

export interface ReportReasonOption { value: string; label: string }

/**
 * A quiet report button, the reasons in a dialog, and the "sent" line once it is sent. What is reported, and the words, come from the
 * caller (a review, a reply, a business); the dialog and what it does are the same for all. `errorFor` turns a refusal into words
 * where the generic ones do not fit.
 */
export function ReportButton({ label, accessibilityLabel, title, reasons, send, returnTo, errorFor = errorText }: {
  label: string;
  accessibilityLabel?: string;
  title: string;
  reasons: readonly ReportReasonOption[];
  send: (reason: string) => Promise<void>;
  returnTo: string;
  errorFor?: (e: unknown) => string;
}) {
  const { colors } = useTheme();
  const requireAuth = useRequireAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  if (sent) return <Txt variant="small" color={colors.primary}>{t('reviews.reportSent')}</Txt>;

  const submit = async () => {
    if (!reason) return;
    setError(null);
    setSending(true);
    try {
      await send(reason);
      setSent(true);
      setOpen(false);
    } catch (e) {
      setError(errorFor(e));
      setSending(false);
    }
  };
  const close = () => { setOpen(false); setReason(null); setError(null); };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        onPress={() => { if (requireAuth(returnTo)) setOpen(true); }}
        style={{ minHeight: minTouch, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Txt variant="small" muted>{label}</Txt>
      </Pressable>
      <ConfirmDialog
        visible={open}
        title={title}
        confirmLabel={t('reviews.reportSend')}
        cancelLabel={t('records.cancel')}
        loading={sending}
        confirmDisabled={reason === null}
        onConfirm={() => void submit()}
        onCancel={close}>
        <View accessibilityRole="radiogroup" style={{ gap: space.xs }}>
          {reasons.map((x) => {
            const selected = x.value === reason;
            return (
              <Pressable
                key={x.value}
                accessibilityRole="radio"
                accessibilityLabel={x.label}
                accessibilityState={{ selected }}
                onPress={() => { setReason(x.value); setError(null); }}
                style={{ minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md,
                  borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}>
                {/* The mark, not only the border colour, says which is chosen; a screen reader hears the selected state instead. */}
                <Txt color={colors.primary}>{selected ? '✓' : ' '}</Txt>
                <Txt style={{ flexShrink: 1 }}>{x.label}</Txt>
              </Pressable>
            );
          })}
        </View>
        {error ? <ErrorText text={error} /> : null}
      </ConfirmDialog>
    </>
  );
}
