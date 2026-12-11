import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Image, View } from 'react-native';

import { defaultSectionId, editorSections, type BizService, type BizSettings, type BizStaff } from '@/data/bizTypes';
import { PET_CLINIC, type Gender } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { toAppError } from '@/lib/errors';
import { localName, NAME_MAX } from '@/lib/names';
import { normalizeSaPhone } from '@/lib/phone';
import { useFormErrors } from '@/lib/useFormErrors';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizServices, useBizSettings, useBizStaff } from '@/state/bizQueries';
import { usePhotoUrls } from '@/state/queries';
import { useClock } from '@/state/clock';
import { Banner } from '@/theme/Banner';
import { space, useTheme } from '@/theme/tokens';
import { Toggle } from '@/theme/Toggle';
import { Button, CheckAbove, Chip, ErrorState, ErrorText, Field, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { countAffected } from '../calendar/attention';
import { Badge } from '../calendar/BizStatusBadge';
import { pickImage } from '../photos/pickImage';
import { AffectedNotice } from './AffectedNotice';
import { EditorActions } from './EditorActions';
import { SectionPicker } from './SectionPicker';

const localPhone = (p: string | null) => (p && /^\+9665\d{8}$/.test(p) ? `0${p.slice(4)}` : p ?? '');

export function StaffEditor() {
  const { business } = useBiz();
  const { id } = useLocalSearchParams<{ id: string }>();
  const settings = useBizSettings(business.id);
  const services = useBizServices(business.id);
  const staff = useBizStaff(business.id);
  if (settings.isPending || services.isPending || staff.isPending) return <Loading />;
  const failed = settings.error ?? services.error ?? staff.error;
  if (failed) return <ErrorState code={failed.code} onRetry={() => { void settings.refetch(); void services.refetch(); void staff.refetch(); }} />;
  const existing = id === 'new' ? null : staff.data!.find((m) => m.id === id) ?? null;
  if (id !== 'new' && !existing) return <ErrorState code="not_found" />;
  return <StaffForm key={existing?.id ?? 'new'} settings={settings.data!} services={services.data!} existing={existing} />;
}

function StaffForm({ settings, services, existing }: { settings: BizSettings; services: BizService[]; existing: BizStaff | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const backend = useBackend();
  // A team member's English job title (0071), only where the backend can store it.
  const titleEnOk = backend.capabilities.staffTitleEn;
  const clock = useClock();
  const lang = currentLang();
  const { business } = useBiz();
  const [sectionId, setSectionId] = useState(existing?.sectionId ?? defaultSectionId(settings));
  // A pet clinic runs in one section and keeps the gender the owner gives each staff member (asked for a new one).
  const petClinic = settings.categorySlug === PET_CLINIC;
  const [chosenGender, setChosenGender] = useState<Gender | null>(existing?.gender ?? null);
  const [name, setName] = useState(existing?.name ?? '');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [titleEn, setTitleEn] = useState(existing?.titleEn ?? '');
  const [phone, setPhone] = useState(localPhone(existing?.phone ?? null));
  const [serviceIds, setServiceIds] = useState<string[]>(existing?.serviceIds ?? []);
  const [showPhoto, setShowPhoto] = useState(existing?.showPhoto ?? false);
  const { errors, setErrors, edit, anyFieldError } = useFormErrors<'name' | 'phone' | 'gender' | 'form'>();
  const [affected, setAffected] = useState<number | null>(null);
  const saving = useRef(false);
  const save = useBizAction(business.id, (input: Parameters<typeof backend.biz.saveStaff>[1]) => backend.biz.saveStaff(business.id, input));
  const remove = useBizAction(business.id, (staffId: string) => backend.biz.deleteStaff(staffId));
  const setActive = useBizAction(business.id, (v: { staffId: string; active: boolean }) => backend.biz.setStaffActive(v.staffId, v.active));
  const setPhoto = useBizAction(business.id, (uri: string | null) => backend.biz.setStaffPhoto(existing!.id, uri));
  const photoUrl = usePhotoUrls(existing?.photoPath ? [existing.photoPath] : []).data?.[existing?.photoPath ?? ''];
  const [photoError, setPhotoError] = useState<string | null>(null);
  const changePhoto = async (remove: boolean) => {
    setPhotoError(null);
    try {
      const uri = remove ? null : await pickImage();
      if (remove || uri) await setPhoto.mutateAsync(uri);
    } catch (e) {
      setPhotoError(errorText(e));
    }
  };

  const gender = settings.sections.find((s) => s.id === sectionId)?.gender ?? 'male';
  const sectionServices = services.filter((s) => s.sectionId === sectionId && (s.active || serviceIds.includes(s.id)));
  // Once linked, only the person may turn their photo on; the owner may always turn it off.
  const photoLocked = existing !== null && existing.linked && !existing.showPhoto;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/manage'));

  const submit = async () => {
    if (saving.current) return;
    const e: typeof errors = {};
    if (!name.trim()) e.name = t('errors.name_required');
    if (phone.trim() && !normalizeSaPhone(phone)) e.phone = t('errors.invalid_phone');
    if (petClinic && chosenGender === null) e.gender = t('bizEd.pickStaffGender');
    setErrors(e);
    if (Object.keys(e).length) return;
    saving.current = true;
    try {
      await save.mutateAsync({
        id: existing?.id, sectionId, name: name.trim(), title: title.trim(), ...(titleEnOk ? { titleEn: titleEn.trim() } : null), phone: phone.trim() ? normalizeSaPhone(phone) : null,
        showPhoto: photoLocked ? false : showPhoto, serviceIds: serviceIds.filter((s) => sectionServices.some((x) => x.id === s)),
        ...(petClinic && chosenGender ? { gender: chosenGender } : null),
      });
      back();
    } catch (err) {
      const code = toAppError(err).code;
      setErrors(code === 'invalid_phone' ? { phone: errorText(err) } : { form: errorText(err) });
      saving.current = false;
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={existing ? t('bizEd.editStaff') : t('bizEd.newStaff')} />
      {existing?.linked ? <Badge icon="check-circle" label={t('bizEd.linked')} color={colors.primary} /> : null}
      <SectionPicker sections={editorSections(settings)} value={sectionId} onChange={(v) => { setSectionId(v); setServiceIds([]); }} fixed={existing !== null} />
      {petClinic ? (
        <View style={{ gap: space.xs }}>
          <Txt variant="small" muted>{t('bizEd.staffGenderLabel')}</Txt>
          <Segmented<Gender | ''>
            label={t('bizEd.staffGenderLabel')}
            options={[{ value: 'male', label: t('bizEd.male') }, { value: 'female', label: t('bizEd.female') }]}
            value={chosenGender ?? ''}
            onChange={(g) => g !== '' && edit(setChosenGender, 'gender')(g)}
          />
          {errors.gender ? <ErrorText text={errors.gender} variant="small" /> : null}
        </View>
      ) : (
        <Txt muted>{t('bizEd.staffGender', { gender: gender === 'male' ? t('bizEd.male') : t('bizEd.female') })}</Txt>
      )}
      <Field label={t('bizEd.staffName')} value={name} onChangeText={edit(setName, 'name')} noAutocorrect maxLength={NAME_MAX} error={errors.name} />
      <Field label={t('bizEd.staffTitle')} value={title} onChangeText={setTitle} maxLength={NAME_MAX} />
      {titleEnOk ? (
        <View style={{ gap: space.xs }}>
          <Field label={t('bizEd.staffTitleEn')} value={titleEn} onChangeText={setTitleEn} maxLength={NAME_MAX} noAutocorrect />
          <Txt variant="small" muted>{t('bizSet.enTextHint')}</Txt>
        </View>
      ) : null}
      <Field label={t('bizEd.staffPhone')} value={phone} onChangeText={edit(setPhone, 'phone')} keyboardType="phone-pad" style={{ writingDirection: 'ltr' }} error={errors.phone} />
      <Txt variant="small" muted>{t('bizEd.staffPhoneHint')}</Txt>
      <Txt variant="small" muted>{t('bizEd.staffServices')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {sectionServices.map((s) => (
          <Chip key={s.id} label={localName(s.nameAr, s.nameEn, lang)} selected={serviceIds.includes(s.id)}
            onPress={() => setServiceIds(serviceIds.includes(s.id) ? serviceIds.filter((x) => x !== s.id) : [...serviceIds, s.id])} />
        ))}
      </View>
      {existing ? (
        <View style={{ gap: space.sm }}>
          <Txt variant="small" muted>{t('bizPhotos.staffPhoto')}</Txt>
          {photoUrl ? <Image accessibilityIgnoresInvertColors source={{ uri: photoUrl }} style={{ width: 96, height: 96, borderRadius: 48 }} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button label={existing.photoPath ? t('bizPhotos.staffReplace') : t('bizPhotos.staffAdd')} variant="secondary" loading={setPhoto.isPending} onPress={() => void changePhoto(false)} />
            {existing.photoPath ? <Button label={t('bizPhotos.staffRemove')} variant="secondary" disabled={setPhoto.isPending} onPress={() => void changePhoto(true)} /> : null}
          </View>
          <Txt variant="small" muted>{t('bizPhotos.staffHint')}</Txt>
          {photoError ? <ErrorText text={photoError} /> : null}
        </View>
      ) : null}
      <Toggle
        label={t('bizEd.showPhoto')}
        value={photoLocked ? false : showPhoto}
        onChange={setShowPhoto}
        disabled={photoLocked}
        hint={existing?.linked ? t('bizEd.photoOnlyThem', { name: existing.name }) : undefined}
      />
      {errors.form ? <ErrorText text={errors.form} /> : null}
      <CheckAbove show={anyFieldError} />
      <Button label={t('bizEd.save')} loading={save.isPending} onPress={() => void submit()} />
      <AffectedNotice count={affected} />
      {existing ? (
        <EditorActions
          active={existing.active}
          remove={() => remove.mutateAsync(existing.id)}
          setActive={(active) => setActive.mutateAsync({ staffId: existing.id, active })}
          onRemoved={back}
          onDeactivated={async () => setAffected(await countAffected(backend, business.id, clock()))}
        />
      ) : null}
    </Screen>
  );
}
