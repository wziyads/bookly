import { useRef, useState } from 'react';

import type { MyBooking } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { Notice } from '@/features/booking/parts';
import { useClock } from '@/state/clock';
import { useCancelBooking } from '@/state/queries';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { useTheme } from '@/theme/tokens';
import { Button, Txt } from '@/theme/ui';

/** The cancel button, its confirmation (with the late warning when due) and the outcome message. */
export function CancelBooking({ booking, onCancelled }: { booking: MyBooking; onCancelled: () => void }) {
  const { colors } = useTheme();
  const now = useClock();
  const cancel = useCancelBooking();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null); // a failure that closed the dialog
  const [retryNote, setRetryNote] = useState<string | null>(null); // a dropped connection, dialog stays
  const busy = useRef(false);

  const msAway = Date.parse(booking.start) - now().getTime();
  const late = msAway < booking.cancelFreeHours * 3_600_000;

  const confirm = async () => {
    if (busy.current) return;
    busy.current = true;
    setRetryNote(null);
    try {
      await cancel.mutateAsync(booking.id);
      setOpen(false);
      onCancelled();
    } catch (e) {
      if (toAppError(e).code === 'network') {
        setRetryNote(errorText(e));
      } else {
        setOpen(false);
        setNotice(errorText(e));
      }
    } finally {
      busy.current = false;
    }
  };

  return (
    <>
      {notice ? <Notice text={notice} /> : null}
      <Button
        label={t('bookings.cancel')}
        variant="danger"
        onPress={() => {
          setNotice(null);
          setRetryNote(null);
          setOpen(true);
        }}
      />
      <ConfirmDialog
        visible={open}
        destructive
        title={t('bookings.cancelTitle')}
        confirmLabel={t('bookings.cancelConfirm')}
        cancelLabel={t('bookings.cancelKeep')}
        loading={cancel.isPending}
        onConfirm={() => void confirm()}
        onCancel={() => setOpen(false)}>
        <Txt>{t('bookings.cancelBody')}</Txt>
        {late ? (
          <Txt color={colors.accent}>
            {t('bookings.lateCancelWarning', { hours: localDigits(String(booking.cancelFreeHours), currentLang()) })}
          </Txt>
        ) : null}
        {retryNote ? <Txt color={colors.danger}>{retryNote}</Txt> : null}
      </ConfirmDialog>
    </>
  );
}
