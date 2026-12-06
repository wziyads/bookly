import { useState } from 'react';

import type { BusinessStatus } from '@/data/bizTypes';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction } from '@/state/bizQueries';
import { useTheme } from '@/theme/tokens';
import { Button, Card, ErrorText, Txt } from '@/theme/ui';

/**
 * Why customers cannot see the business yet, with the admin's reason for the owner when there is one; nothing once
 * approved; a closed one says it is closed for good. The reason is the owner's: staff see the headline only (the server already sends them none, 0054).
 * A rejected business's owner (`isOwner`, with the `businessId`) can send it back for review after fixing its details.
 */
export function StatusBanner({ status, note = '', businessId, isOwner = false }: {
  status: BusinessStatus; note?: string; businessId?: string; isOwner?: boolean;
}) {
  const { colors } = useTheme();
  // The business a resubmission was just sent for; the banner reads pending at once, until the refreshed list agrees.
  const [sentFor, setSentFor] = useState<string | null>(null);
  // Cleared in render (not an effect) as soon as the status is no longer rejected, so a later rejection shows afresh.
  const [lastStatus, setLastStatus] = useState(status);
  if (lastStatus !== status) {
    setLastStatus(status);
    if (status !== 'rejected') setSentFor(null);
  }
  if (status === 'approved') return null;
  const shown = sentFor !== null && sentFor === businessId && status === 'rejected' ? 'pending' : status;
  const headline = shown === 'pending' ? t('biz.pending') : shown === 'rejected' ? t('biz.rejected') : shown === 'closed' ? t('biz.closed') : t('biz.suspended');
  const canResubmit = shown === 'rejected' && isOwner && businessId !== undefined;
  return (
    <Card style={{ borderColor: colors.accent }}>
      <Txt color={colors.accent}>{headline}</Txt>
      {isOwner && shown !== 'pending' && note.trim() ? <Txt>{t('biz.reason', { note: note.trim() })}</Txt> : null}
      {canResubmit ? <Resubmit businessId={businessId} onSent={() => setSentFor(businessId)} /> : null}
    </Card>
  );
}

/** Its own component, so the banner needs no backend until a rejected owner can press the button. */
function Resubmit({ businessId, onSent }: { businessId: string; onSent: () => void }) {
  const backend = useBackend();
  const [error, setError] = useState<string | null>(null);
  const resubmit = useBizAction(businessId, (id: string) => backend.biz.resubmit(id));
  const send = async () => {
    setError(null);
    try {
      await resubmit.mutateAsync(businessId);
      onSent();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <>
      <Txt>{t('biz.resubmitHint')}</Txt>
      {error ? <ErrorText text={error} /> : null}
      <Button label={t('biz.resubmit')} loading={resubmit.isPending} onPress={() => void send()} />
    </>
  );
}
