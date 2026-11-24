import { useState } from 'react';

import type { BusinessStatus } from '@/data/bizTypes';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction } from '@/state/bizQueries';
import { useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

/**
 * Why customers cannot see the business yet, with the admin's reason when there is one; nothing once approved.
 * A rejected business's owner (`isOwner`, with the `businessId`) can send it back for review after fixing its details.
 */
export function StatusBanner({ status, note = '', businessId, isOwner = false }: {
  status: BusinessStatus; note?: string; businessId?: string; isOwner?: boolean;
}) {
  const { colors } = useTheme();
  const [sent, setSent] = useState(false);
  if (status === 'approved') return null;
  // Once sent, the banner reads pending at once; the refreshed business list then agrees.
  const shown = sent && status === 'rejected' ? 'pending' : status;
  const headline = shown === 'pending' ? t('biz.pending') : shown === 'rejected' ? t('biz.rejected') : t('biz.suspended');
  const canResubmit = shown === 'rejected' && isOwner && businessId !== undefined;
  return (
    <Card style={{ borderColor: colors.accent }}>
      <Txt color={colors.accent}>{headline}</Txt>
      {shown !== 'pending' && note.trim() ? <Txt>{t('biz.reason', { note: note.trim() })}</Txt> : null}
      {canResubmit ? <Resubmit businessId={businessId} onSent={() => setSent(true)} /> : null}
    </Card>
  );
}

/** Its own component, so the banner needs no backend until a rejected owner can press the button. */
function Resubmit({ businessId, onSent }: { businessId: string; onSent: () => void }) {
  const { colors } = useTheme();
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
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      <Button label={t('biz.resubmit')} loading={resubmit.isPending} onPress={() => void send()} />
    </>
  );
}
