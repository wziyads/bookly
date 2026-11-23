import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';

import { defaultSectionId, editorSections, type BizRoom, type BizSettings } from '@/data/bizTypes';
import { t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { NAME_MAX } from '@/lib/names';
import { useFormErrors } from '@/lib/useFormErrors';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizRooms, useBizSettings } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { useTheme } from '@/theme/tokens';
import { Button, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { EditorActions } from './EditorActions';
import { SectionPicker } from './SectionPicker';

export function RoomEditor() {
  const { business } = useBiz();
  const { id } = useLocalSearchParams<{ id: string }>();
  const settings = useBizSettings(business.id);
  const rooms = useBizRooms(business.id);
  if (settings.isPending || rooms.isPending) return <Loading />;
  const failed = settings.error ?? rooms.error;
  if (failed) return <ErrorState code={failed.code} onRetry={() => { void settings.refetch(); void rooms.refetch(); }} />;
  const existing = id === 'new' ? null : rooms.data!.find((r) => r.id === id) ?? null;
  if (id !== 'new' && !existing) return <ErrorState code="not_found" />;
  return <RoomForm key={existing?.id ?? 'new'} settings={settings.data!} existing={existing} />;
}

function RoomForm({ settings, existing }: { settings: BizSettings; existing: BizRoom | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const backend = useBackend();
  const { business } = useBiz();
  const [sectionId, setSectionId] = useState(existing?.sectionId ?? defaultSectionId(settings));
  const [name, setName] = useState(existing?.name ?? '');
  const { errors, setErrors, edit } = useFormErrors<'name' | 'form'>();
  const saving = useRef(false);
  const save = useBizAction(business.id, (input: Parameters<typeof backend.biz.saveRoom>[1]) => backend.biz.saveRoom(business.id, input));
  const remove = useBizAction(business.id, (roomId: string) => backend.biz.deleteRoom(roomId));
  const setActive = useBizAction(business.id, (v: { roomId: string; active: boolean }) => backend.biz.setRoomActive(v.roomId, v.active));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/manage'));

  const submit = async () => {
    if (saving.current) return;
    if (!name.trim()) { setErrors({ name: t('errors.name_required') }); return; }
    saving.current = true;
    try {
      await save.mutateAsync({ id: existing?.id, sectionId, name: name.trim() });
      back();
    } catch (e) {
      setErrors({ form: errorText(e) });
      saving.current = false;
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={existing ? t('bizEd.editRoom') : t('bizEd.newRoom')} />
      <SectionPicker sections={editorSections(settings)} value={sectionId} onChange={setSectionId} fixed={existing !== null} />
      <Field label={t('bizEd.roomName')} value={name} onChangeText={edit(setName, 'name')} noAutocorrect maxLength={NAME_MAX} error={errors.name} />
      {errors.form ? <Txt color={colors.danger}>{errors.form}</Txt> : null}
      <Button label={t('bizEd.save')} loading={save.isPending} onPress={() => void submit()} />
      {existing ? (
        <EditorActions
          active={existing.active}
          remove={() => remove.mutateAsync(existing.id)}
          setActive={(active) => setActive.mutateAsync({ roomId: existing.id, active })}
          onRemoved={back}
        />
      ) : null}
    </Screen>
  );
}
