import { useRef, useState } from 'react';
import { View } from 'react-native';

import { RECORD_LIMITS } from '@/data/pets';
import { PET_RECORD_KINDS, type PetRecord, type PetRecordInput, type PetRecordKind } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { addMonths, riyadhDay } from '@/lib/dates';
import { useFormErrors } from '@/lib/useFormErrors';
import { useClock } from '@/state/clock';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, CheckAbove, Chip, Field, Segmented, Txt } from '@/theme/ui';

import { DateInput } from './DateInput';
import { dayFrom, kindText, NO_DATE, partsOf, recordErrorText, type DateParts } from './recordText';

const DUE_CHOICES = [['inOneMonth', 1], ['inThreeMonths', 3], ['inOneYear', 12]] as const;

/**
 * Adds a record or corrects `existing`: kind, name, the day, an optional next due day and note. Checked here first (a
 * day not after today, a next due day after it, the Gregorian year); `save` sends it, and what it refuses is shown in
 * the record's words. `startToday`: a new record starts on today (a clinic records the visit), else empty (an older one).
 */
export function RecordForm({ existing, startToday = false, save, onDone }: {
  existing: PetRecord | null; startToday?: boolean; save: (input: PetRecordInput) => Promise<unknown>; onDone: () => void;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const today = riyadhDay(useClock()());
  const [kind, setKind] = useState<PetRecordKind>(existing?.kind ?? 'vaccine');
  const [name, setName] = useState(existing?.name ?? '');
  const [given, setGiven] = useState<DateParts>(partsOf(existing?.givenOn ?? (startToday ? today : null), lang));
  const [due, setDue] = useState<DateParts>(partsOf(existing?.nextDue ?? null, lang));
  const [note, setNote] = useState(existing?.note ?? '');
  const { errors, setErrors, edit, anyFieldError } = useFormErrors<'name' | 'given' | 'due' | 'form'>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  const givenDay = dayFrom(given);
  const dueDay = dayFrom(due);
  // Quick next due days count from the day given (today until it is a real day).
  const dueBase = givenDay && givenDay !== 'bad' && givenDay !== 'hijri' ? givenDay : today;
  // Typing or a quick choice: the field's error goes at once.
  const changeGiven = edit(setGiven, 'given');
  const changeDue = edit(setDue, 'due');

  const submit = async () => {
    if (saving.current) return;
    const e: typeof errors = {};
    if (!name.trim()) e.name = t('errors.name_required');
    if (givenDay === null || givenDay === 'bad') e.given = t('records.dateBad');
    else if (givenDay === 'hijri') e.given = t('records.dateHijri');
    else if (givenDay > today) e.given = t('records.dateFuture');
    if (dueDay === 'bad') e.due = t('records.dateBad');
    else if (dueDay === 'hijri') e.due = t('records.dateHijri');
    else if (dueDay !== null && typeof givenDay === 'string' && givenDay !== 'bad' && givenDay !== 'hijri' && dueDay <= givenDay) e.due = t('records.dueAfter');
    setErrors(e);
    if (Object.keys(e).length || typeof givenDay !== 'string' || dueDay === 'bad' || dueDay === 'hijri') return;
    saving.current = true;
    setBusy(true);
    try {
      await save({ ...(existing ? { id: existing.id } : null), kind, name: name.trim(), givenOn: givenDay, nextDue: dueDay, note: note.trim() });
      onDone();
    } catch (err) {
      setErrors({ form: recordErrorText(err) });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <Card>
      <View accessibilityLabel={existing ? t('records.editTitle') : t('records.newTitle')} style={{ gap: space.md }}>
        <Txt variant="heading" heading>{existing ? t('records.editTitle') : t('records.newTitle')}</Txt>
        <View style={{ gap: space.xs }}>
          <Txt variant="small" muted>{t('records.kind')}</Txt>
          <Segmented<PetRecordKind> label={t('records.kind')} options={PET_RECORD_KINDS.map((k) => ({ value: k, label: kindText(k) }))} value={kind} onChange={setKind} />
        </View>
        <Field label={t('records.name')} placeholder={t('records.namePlaceholder')} value={name} onChangeText={edit(setName, 'name')} noAutocorrect maxLength={RECORD_LIMITS.nameMax} error={errors.name} />
        <DateInput label={t('records.date')} value={given} onChange={changeGiven} error={errors.given}>
          <Chip label={t('records.setToday')} selected={givenDay === today} onPress={() => changeGiven(partsOf(today, lang))} />
        </DateInput>
        <DateInput label={t('records.nextDue')} value={due} onChange={changeDue} error={errors.due}>
          {DUE_CHOICES.map(([key, months]) => {
            const day = addMonths(dueBase, months);
            return <Chip key={key} label={t(`records.${key}`)} selected={dueDay === day} onPress={() => changeDue(partsOf(day, lang))} />;
          })}
          <Chip label={t('records.noDue')} selected={dueDay === null} onPress={() => changeDue(NO_DATE)} />
        </DateInput>
        <Field label={t('records.note')} value={note} onChangeText={setNote} maxLength={RECORD_LIMITS.noteMax} multiline />
        {errors.form ? <Txt color={colors.danger}>{errors.form}</Txt> : null}
        <CheckAbove show={anyFieldError} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button label={t('records.save')} loading={busy} onPress={() => void submit()} />
          <Button label={t('records.cancel')} variant="secondary" disabled={busy} onPress={onDone} />
        </View>
      </View>
    </Card>
  );
}
