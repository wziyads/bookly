import { useState } from 'react';

import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { toAppError } from '@/lib/errors';
import { useBackend } from '@/state/BackendProvider';
import { useMyBusinesses } from '@/state/bizQueries';
import { clearAllDrafts } from '@/state/draft';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { Button, ErrorText, Txt } from '@/theme/ui';

/** Profile: delete the account after one clear confirmation (App Store and PDPL). Success signs the person out. */
export function DeleteAccount() {
  const backend = useBackend();
  const ownsClosed = useMyBusinesses().data?.some((b) => b.role === 'owner' && b.status === 'closed') ?? false;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await backend.deleteAccount();
      clearAllDrafts(); // the account is gone: its saved booking drafts must not outlive it
    } catch (e) {
      // Where an owner can close a business in the app, the refusal says how.
      setError(backend.capabilities.closeBusiness && toAppError(e).code === 'owns_business' ? t('profile.ownsBusinessClose') : errorText(e));
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {/* Above the button, which is last on the screen: below it the text would be past the edge. */}
      {error ? <ErrorText text={error} /> : null}
      <Button label={t('profile.deleteAccount')} variant="danger" onPress={() => { setError(null); setOpen(true); }} />
      <ConfirmDialog
        visible={open}
        title={t('profile.deleteTitle')}
        confirmLabel={t('profile.deleteConfirm')}
        cancelLabel={t('profile.deleteKeep')}
        destructive
        loading={busy}
        onConfirm={() => void confirm()}
        onCancel={() => setOpen(false)}>
        <Txt>{t('profile.deleteBody')}</Txt>
        {ownsClosed ? <Txt>{t('profile.deleteClosedNote')}</Txt> : null}
      </ConfirmDialog>
    </>
  );
}
