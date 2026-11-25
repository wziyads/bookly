import { useState } from 'react';

import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useBackend } from '@/state/BackendProvider';
import { clearAllDrafts } from '@/state/draft';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { useTheme } from '@/theme/tokens';
import { Button, Txt } from '@/theme/ui';

/** Profile: delete the account after one clear confirmation (App Store and PDPL). Success signs the person out. */
export function DeleteAccount() {
  const { colors } = useTheme();
  const backend = useBackend();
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
      setError(errorText(e));
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button label={t('profile.deleteAccount')} variant="danger" onPress={() => { setError(null); setOpen(true); }} />
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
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
      </ConfirmDialog>
    </>
  );
}
