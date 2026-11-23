import { useRef, useState } from 'react';

import type { MyBooking } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { countText } from '@/i18n/count';
import { errorText } from '@/i18n/errorText';
import { hoursPhrase } from '@/lib/hoursPhrase';
import { toAppError } from '@/lib/errors';
import { useClock } from '@/state/clock';
import { useCancelBooking } from '@/state/queries';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { useTheme } from '@/theme/tokens';
import { Button, Txt } from '@/theme/ui';

/**
 * Until when the customer may cancel, and what the free window counts from: when the staff member leaves for a home
 * visit (as the server, 0036), the start for a visit in the shop.
 */
export const cancelFrom = (b: Pick<MyBooking, 'atHome' | 'busyFrom' | 'start'>): string => (b.atHome ? b.busyFrom : b.start);

/**
 * The cancel button, its confirmation (with the late warning when due) and the outcome message. For a group,
 * `booking` is a person still to come (cancelling them cancels the group) and the free window counts from the
 * group's first start. For a home visit it counts from when the staff member leaves.
 */
export function CancelBooking({ booking, group, onCancelled, onNotice }: {
  booking: MyBooking;
  group?: { size: number; firstStart: string };
  onCancelled: () => void;
  onNotice: (text: string | null) => void;
}) {
  const { colors } = useTheme();
  const now = useClock();
  const cancel = useCancelBooking();
  const [open, setOpen] = useState(false);
  const [retryNote, setRetryNote] = useState<string | null>(null); // a dropped connection, dialog stays
  const busy = useRef(false);

  const msAway = Date.parse(group?.firstStart ?? cancelFrom(booking)) - now().getTime();
  // Cancelling a free site visit is never late (the venue's free-cancel hours are for its sessions; 0043).
  const late = !booking.siteVisit && msAway < booking.cancelFreeHours * 3_600_000;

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
        onNotice(errorText(e));
      }
    } finally {
      busy.current = false;
    }
  };

  return (
    <>
      <Button
        label={t(group ? 'bookings.groupCancel' : 'bookings.cancel')}
        variant="danger"
        onPress={() => {
          onNotice(null);
          setRetryNote(null);
          setOpen(true);
        }}
      />
      <ConfirmDialog
        visible={open}
        destructive
        title={t(group ? 'bookings.groupCancelTitle' : 'bookings.cancelTitle')}
        confirmLabel={t(group ? 'bookings.groupCancelConfirm' : 'bookings.cancelConfirm')}
        cancelLabel={t('bookings.cancelKeep')}
        loading={cancel.isPending}
        onConfirm={() => void confirm()}
        onCancel={() => setOpen(false)}>
        <Txt>{group ? t('bookings.groupCancelBody', { people: countText('group.people', group.size) }) : t('bookings.cancelBody')}</Txt>
        {late ? (
          <Txt color={colors.accent}>
            {t(!group && booking.atHome ? 'bookings.lateCancelWarningHome' : 'bookings.lateCancelWarning',
              { hours: hoursPhrase(booking.cancelFreeHours, currentLang()) })}
          </Txt>
        ) : null}
        {retryNote ? <Txt color={colors.danger}>{retryNote}</Txt> : null}
      </ConfirmDialog>
    </>
  );
}
