import { useState } from 'react';

import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { toAppError } from '@/lib/errors';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { useTheme } from '@/theme/tokens';
import { Button, Txt } from '@/theme/ui';

/**
 * Deactivate / activate and delete for an existing row. A row with bookings cannot be deleted ('in_use'):
 * the message says so and the deactivate button is right there.
 */
export function EditorActions({ active, remove, setActive, onRemoved, onDeactivated }: {
  active: boolean;
  remove: () => Promise<unknown>;
  setActive: (active: boolean) => Promise<unknown>;
  onRemoved: () => void;
  onDeactivated?: () => Promise<void>;
}) {
  const { colors } = useTheme();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [inUse, setInUse] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doRemove = async () => {
    setBusy(true);
    setError(null);
    try {
      await remove();
      setConfirm(false);
      onRemoved();
    } catch (e) {
      setConfirm(false);
      if (toAppError(e).code === 'in_use') setInUse(true);
      else setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      await setActive(!active);
      setInUse(false);
      if (active && onDeactivated) await onDeactivated();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {inUse ? <Txt color={colors.danger}>{t('bizEd.inUse')}</Txt> : null}
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      <Button label={active ? t('bizEd.deactivate') : t('bizEd.activate')} variant="secondary" disabled={busy} onPress={() => void toggle()} />
      <Button label={t('bizEd.delete')} variant="danger" disabled={busy} onPress={() => setConfirm(true)} />
      <ConfirmDialog
        visible={confirm}
        title={t('bizEd.deleteTitle')}
        confirmLabel={t('bizEd.deleteConfirm')}
        cancelLabel={t('bizEd.keep')}
        destructive
        loading={busy}
        onConfirm={() => void doRemove()}
        onCancel={() => setConfirm(false)}>
        <Txt>{t('bizEd.deleteBody')}</Txt>
      </ConfirmDialog>
    </>
  );
}
