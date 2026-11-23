import { useState } from 'react';
import { View } from 'react-native';

import { supersededIds } from '@/data/pets';
import type { PetRecord, PetRecordInput } from '@/data/types';
import { RecordForm } from '@/features/pets/records/RecordForm';
import { RecordItem } from '@/features/pets/records/RecordItem';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useClinicRecords } from '@/state/bizQueries';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

/**
 * A pet booking's records panel for the clinic: the pet's records as the server lets the clinic see them (the owner's
 * labelled «أضافها المالك»), its own new ones correctable (the server says which). `canAdd`: this booking is a visit
 * (completed, or confirmed from its day on), so «إضافة سجل» is offered; the server still decides, and its no_visit reads
 * «يمكن إضافة السجل بعد الزيارة», which `beforeVisit` (an upcoming booking) shows in place of the button. When the records
 * functions are missing (a project without them yet) the panel is left out; any other failure shows it with a retry.
 */
export function ClinicRecords({ businessId, petId, canAdd, beforeVisit }: { businessId: string; petId: string; canAdd: boolean; beforeVisit: boolean }) {
  const { colors } = useTheme();
  const backend = useBackend();
  const records = useClinicRecords(businessId, petId);
  const save = useBizAction(businessId, (input: PetRecordInput) => backend.biz.saveClinicRecord(businessId, petId, input));
  const [editing, setEditing] = useState<PetRecord | 'new' | null>(null);

  if (records.isPending || (records.isError && records.error.code === 'not_supported')) return null;
  const list = records.data ?? [];
  const replaced = supersededIds(list);
  const form = (existing: PetRecord | null) => (
    <RecordForm key={existing?.id ?? 'new'} existing={existing} startToday save={(input) => save.mutateAsync(input)} onDone={() => setEditing(null)} />
  );

  return (
    <Card>
      <View accessibilityLabel={t('records.title')} style={{ gap: space.sm }}>
        <Txt variant="heading" heading>{t('records.title')}</Txt>
        <Txt variant="small" muted>{t('records.clinicHint')}</Txt>
        {records.isError ? (
          <>
            <Txt color={colors.danger}>{errorText(records.error)}</Txt>
            <Button label={t('common.retry')} variant="secondary" onPress={() => void records.refetch()} />
          </>
        ) : null}
        {records.isSuccess && list.length === 0 && editing === null ? <Txt muted>{t('records.none')}</Txt> : null}
        {list.map((r) => (editing !== 'new' && editing?.id === r.id
          ? form(r)
          : <RecordItem key={r.id} record={r} superseded={replaced.has(r.id)} onEdit={r.editable ? () => setEditing(r) : undefined} />))}
        {editing === 'new' ? form(null) : null}
        {records.isSuccess && editing === null && canAdd ? <Button label={t('records.add')} variant="secondary" onPress={() => setEditing('new')} /> : null}
        {records.isSuccess && !canAdd && beforeVisit ? <Txt variant="small" muted>{t('errors.no_visit')}</Txt> : null}
      </View>
    </Card>
  );
}
