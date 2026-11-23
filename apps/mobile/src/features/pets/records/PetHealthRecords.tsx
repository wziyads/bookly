import { useState } from 'react';
import { View } from 'react-native';

import { supersededIds } from '@/data/pets';
import type { Pet, PetRecord, PetRecordInput } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useBackend } from '@/state/BackendProvider';
import { usePetRecordAction, usePetRecords } from '@/state/queries';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

import { RecordForm } from './RecordForm';
import { RecordItem } from './RecordItem';
import { clinicText, recordErrorText } from './recordText';

/**
 * The pet page's «السجل الصحي»: every record of the pet, newest first; the owner adds older ones, corrects their own and
 * may delete any (a clinic's too) after confirming. When the records functions are missing (a project without them yet)
 * the section is left out; any other failure shows it with the error and a retry.
 */
export function PetHealthRecords({ pet }: { pet: Pick<Pet, 'id'> }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const records = usePetRecords(pet.id, true);
  const save = usePetRecordAction(pet.id, (input: PetRecordInput) => backend.savePetRecord(pet.id, input));
  const remove = usePetRecordAction(pet.id, (id: string) => backend.deletePetRecord(id));
  const [editing, setEditing] = useState<PetRecord | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PetRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (records.isPending || (records.isError && records.error.code === 'not_supported')) return null;
  const list = records.data ?? [];
  const replaced = supersededIds(list);

  const doDelete = async () => {
    if (!deleting) return;
    setDeleteError(null);
    try {
      await remove.mutateAsync(deleting.id);
      setDeleting(null);
    } catch (err) {
      setDeleteError(recordErrorText(err));
    }
  };

  return (
    <Card>
      <View accessibilityLabel={t('records.title')} style={{ gap: space.sm }}>
        <Txt variant="heading" heading>{t('records.title')}</Txt>
        <Txt variant="small" muted>{t('records.hint')}</Txt>
        {records.isError ? (
          <>
            <Txt color={colors.danger}>{errorText(records.error)}</Txt>
            <Button label={t('common.retry')} variant="secondary" onPress={() => void records.refetch()} />
          </>
        ) : null}
        {records.isSuccess && list.length === 0 && editing === null ? <Txt muted>{t('records.none')}</Txt> : null}
        {list.map((r) => (editing !== 'new' && editing?.id === r.id ? (
          <RecordForm key={r.id} existing={r} save={(input) => save.mutateAsync(input)} onDone={() => setEditing(null)} />
        ) : (
          <RecordItem
            key={r.id}
            record={r}
            superseded={replaced.has(r.id)}
            onEdit={r.editable ? () => setEditing(r) : undefined}
            onDelete={() => { setDeleteError(null); setDeleting(r); }}
          />
        )))}
        {editing === 'new' ? <RecordForm existing={null} save={(input) => save.mutateAsync(input)} onDone={() => setEditing(null)} /> : null}
        {records.isSuccess && editing === null ? <Button label={t('records.add')} variant="secondary" onPress={() => setEditing('new')} /> : null}
      </View>
      <ConfirmDialog
        visible={deleting !== null}
        title={t('records.deleteTitle', { name: deleting?.name ?? '' })}
        confirmLabel={t('records.deleteConfirm')}
        cancelLabel={t('records.deleteKeep')}
        destructive
        loading={remove.isPending}
        onConfirm={() => void doDelete()}
        onCancel={() => setDeleting(null)}>
        <Txt>{deleting && !deleting.addedByOwner ? t('records.deleteClinicBody', { clinic: clinicText(deleting, lang) }) : t('records.deleteBody')}</Txt>
        {deleteError ? <Txt color={colors.danger}>{deleteError}</Txt> : null}
      </ConfirmDialog>
    </Card>
  );
}
