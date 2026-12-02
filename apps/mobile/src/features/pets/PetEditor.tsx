import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { SignInPrompt } from '@/features/bookings/SignInPrompt';
import { PET_LIMITS } from '@/data/pets';
import { PET_SEXES, PET_SIZES, PET_SPECIES, type Pet, type PetSex, type PetSize, type PetSpecies } from '@/data/types';
import { parsePrice, parseWhole } from '@/features/biz/editors/numbers';
import { pickImage } from '@/features/biz/photos/pickImage';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { useFormErrors } from '@/lib/useFormErrors';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useClock } from '@/state/clock';
import { setDraft } from '@/state/draft';
import { useMyPets, usePetAction } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { Button, CheckAbove, Chip, ErrorState, Field, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { PetAvatar } from './MyPets';
import { localDecimal, sexText, sizeText, speciesText } from './petText';
import { PetHealthRecords } from './records/PetHealthRecords';

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? '';
const back = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

/**
 * The birth date from a typed year and month: none when both are empty, else the 1st of that month (an unchanged
 * month keeps the saved day). Not after the current month in Riyadh; 'bad' when incomplete or out of range, 'hijri'
 * for a year that looks Hijri (1300–1599: the field asks for the Gregorian one).
 */
export function birthFrom(year: string, month: string, today: string, saved: string | null): string | null | 'bad' | 'hijri' {
  if (!year.trim() && !month.trim()) return null;
  if (parseWhole(year, 1300, 1599) !== null) return 'hijri';
  const y = parseWhole(year, 1900, 9999);
  const m = parseWhole(month, 1, 12);
  if (y === null || m === null) return 'bad';
  const ym = `${y}-${String(m).padStart(2, '0')}`;
  if (ym > today.slice(0, 7)) return 'bad';
  return saved?.startsWith(ym) ? saved : `${ym}-01`;
}

/**
 * Route /pet/[id] (`new` for a new pet): the pet's details and, once it exists, its health record (reminder notifications
 * open it). `forService`: added from that service's booking, which then books it.
 */
export function PetEditor() {
  const params = useLocalSearchParams<{ id?: string; forService?: string }>();
  const id = one(params.id);
  const { status } = useAuth();
  const pets = useMyPets(status === 'ready');
  if (status === 'loading' || (status === 'ready' && pets.isPending)) return <Loading />;
  if (status !== 'ready') {
    // Back to this very screen after signing in, with its service if it had one.
    const service = one(params.forService);
    const returnTo = `/pet/${encodeURIComponent(id || 'new')}${service ? `?forService=${encodeURIComponent(service)}` : ''}`;
    return <SignInPrompt returnTo={returnTo} title={t('pets.mine')} prompt={t('pets.signInPrompt')} />;
  }
  if (pets.isError) return <ErrorState code={pets.error.code} onRetry={() => void pets.refetch()} />;
  const existing = id === 'new' ? null : pets.data?.find((p) => p.id === id) ?? null;
  if (id !== 'new' && !existing) return <ErrorState code="not_found" />;
  return <PetForm key={existing?.id ?? 'new'} existing={existing} forService={one(params.forService) || null} />;
}

function PetForm({ existing, forService }: { existing: Pet | null; forService: string | null }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const today = riyadhDay(useClock()());
  const [name, setName] = useState(existing?.name ?? '');
  const [species, setSpecies] = useState<PetSpecies>(existing?.species ?? 'cat');
  const [size, setSize] = useState<PetSize | null>(existing?.size ?? null);
  const [sex, setSex] = useState<PetSex>(existing?.sex ?? 'unknown');
  const [breed, setBreed] = useState(existing?.breed ?? '');
  const [year, setYear] = useState(existing?.birthDate ? localDigits(existing.birthDate.slice(0, 4), lang) : '');
  const [month, setMonth] = useState(existing?.birthDate ? localDigits(String(Number(existing.birthDate.slice(5, 7))), lang) : '');
  const [weight, setWeight] = useState(existing?.weightKg != null ? localDecimal(existing.weightKg) : '');
  const { errors, setErrors, edit, anyFieldError } = useFormErrors<'name' | 'size' | 'birth' | 'weight' | 'form'>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const saving = useRef(false);
  const save = usePetAction((input: Parameters<typeof backend.savePet>[0]) => backend.savePet(input));
  const remove = usePetAction((petId: string) => backend.deletePet(petId));
  const setPhoto = usePetAction((uri: string | null) => backend.uploadPetPhoto(existing!.id, uri));

  const submit = async () => {
    if (saving.current) return;
    const e: typeof errors = {};
    if (!name.trim()) e.name = t('errors.name_required');
    if (!size) e.size = t('pets.pickSize');
    const birthDate = birthFrom(year, month, today, existing?.birthDate ?? null);
    if (birthDate === 'bad') e.birth = t('pets.birthInvalid');
    if (birthDate === 'hijri') e.birth = t('pets.birthHijri');
    const kg = weight.trim() ? parsePrice(weight) : null;
    if (weight.trim() && (kg === null || kg < PET_LIMITS.weightMin || kg > PET_LIMITS.weightMax)) e.weight = t('pets.weightInvalid');
    setErrors(e);
    if (Object.keys(e).length || !size || birthDate === 'bad' || birthDate === 'hijri') return;
    saving.current = true;
    try {
      const pet = await save.mutateAsync({ id: existing?.id, name: name.trim(), species, breed: breed.trim(), birthDate, sex, weightKg: kg, size });
      // Added from a booking: that booking is now for this pet.
      if (!existing && forService) setDraft(forService, { petId: pet.id });
      back();
    } catch (err) {
      setErrors({ form: errorText(err) });
      saving.current = false;
    }
  };

  const changePhoto = async (removePhoto: boolean) => {
    setPhotoError(null);
    try {
      const uri = removePhoto ? null : await pickImage();
      if (removePhoto || uri) await setPhoto.mutateAsync(uri);
    } catch (err) {
      setPhotoError(errorText(err));
    }
  };

  const doDelete = async () => {
    if (!existing) return;
    setDeleteError(null);
    try {
      await remove.mutateAsync(existing.id);
      setConfirmDelete(false);
      back();
    } catch (err) {
      setDeleteError(errorText(err));
    }
  };

  return (
    <Screen scroll>
      <Button label={t('pets.back')} variant="secondary" onPress={back} />
      <Banner title={existing ? t('pets.editTitle') : t('pets.newTitle')} />
      {existing ? (
        <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
          <Txt variant="small" muted>{t('pets.photo')}</Txt>
          <PetAvatar pet={existing} size={96} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button label={existing.photoPath ? t('pets.photoReplace') : t('pets.photoAdd')} variant="secondary" loading={setPhoto.isPending} onPress={() => void changePhoto(false)} />
            {existing.photoPath ? <Button label={t('pets.photoRemove')} variant="secondary" disabled={setPhoto.isPending} onPress={() => void changePhoto(true)} /> : null}
          </View>
          {photoError ? <Txt color={colors.danger}>{photoError}</Txt> : null}
        </View>
      ) : null}
      <Field label={t('pets.name')} value={name} onChangeText={edit(setName, 'name')} noAutocorrect maxLength={PET_LIMITS.nameMax} error={errors.name} />
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('pets.species')}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {PET_SPECIES.map((s) => <Chip key={s} label={speciesText(s)} selected={species === s} onPress={() => setSpecies(s)} />)}
        </View>
      </View>
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('pets.size')}</Txt>
        <Segmented<PetSize | ''>
          label={t('pets.size')}
          options={PET_SIZES.map((s) => ({ value: s, label: sizeText(s) }))}
          value={size ?? ''}
          onChange={(v) => v !== '' && edit(setSize, 'size')(v)}
        />
        <Txt variant="small" muted>{t('pets.sizeHint')}</Txt>
        {errors.size ? <Txt variant="small" color={colors.danger}>{errors.size}</Txt> : null}
      </View>
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('pets.sex')}</Txt>
        <Segmented<PetSex> label={t('pets.sex')} options={PET_SEXES.map((s) => ({ value: s, label: sexText(s) }))} value={sex} onChange={setSex} />
      </View>
      <Field label={t('pets.breed')} value={breed} onChangeText={setBreed} noAutocorrect maxLength={PET_LIMITS.breedMax} />
      <View style={{ gap: space.xs }}>
        <Txt variant="small" muted>{t('pets.birth')}</Txt>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Field label={t('pets.birthYear')} value={year} onChangeText={edit(setYear, 'birth')} keyboardType="number-pad" maxLength={4} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={t('pets.birthMonth')} value={month} onChangeText={edit(setMonth, 'birth')} keyboardType="number-pad" maxLength={2} />
          </View>
        </View>
        {errors.birth ? <Txt variant="small" color={colors.danger}>{errors.birth}</Txt> : null}
      </View>
      <Field label={t('pets.weight')} value={weight} onChangeText={edit(setWeight, 'weight')} keyboardType="decimal-pad" maxLength={6} error={errors.weight} />
      {existing ? null : <Txt variant="small" muted>{t('pets.photoLater')}</Txt>}
      <Txt variant="small" muted>{t('pets.privacy')}</Txt>
      {errors.form ? <Txt color={colors.danger}>{errors.form}</Txt> : null}
      <CheckAbove show={anyFieldError} />
      <Button label={t('pets.save')} loading={save.isPending} onPress={() => void submit()} />
      {existing ? (
        <>
          <PetHealthRecords pet={existing} />
          <Button label={t('pets.delete')} variant="danger" disabled={remove.isPending} onPress={() => { setDeleteError(null); setConfirmDelete(true); }} />
          <ConfirmDialog
            visible={confirmDelete}
            title={t('pets.deleteTitle', { name: existing.name })}
            confirmLabel={t('pets.deleteConfirm')}
            cancelLabel={t('pets.deleteKeep')}
            destructive
            loading={remove.isPending}
            onConfirm={() => void doDelete()}
            onCancel={() => setConfirmDelete(false)}>
            <Txt>{t('pets.deleteBody')}</Txt>
            {deleteError ? <Txt color={colors.danger}>{deleteError}</Txt> : null}
          </ConfirmDialog>
        </>
      ) : null}
    </Screen>
  );
}
