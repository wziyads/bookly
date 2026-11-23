import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { defaultSectionId, editorSections, type BizService, type BizSettings, type BizStaff } from '@/data/bizTypes';
import { SIZE_PRICE_MAX } from '@/data/pets';
import { PET_CLINIC, type SizePrices } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import { errorText } from '@/i18n/errorText';
import { NAME_MAX } from '@/lib/names';
import { useFormErrors } from '@/lib/useFormErrors';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizServices, useBizSettings, useBizStaff } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { space, useTheme } from '@/theme/tokens';
import { Toggle } from '@/theme/Toggle';
import { Button, CheckAbove, Chip, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { EditorActions } from './EditorActions';
import { parsePrice, parseWhole } from './numbers';
import { SectionPicker } from './SectionPicker';

export function ServiceEditor() {
  const { business } = useBiz();
  const { id } = useLocalSearchParams<{ id: string }>();
  const settings = useBizSettings(business.id);
  const services = useBizServices(business.id);
  const staff = useBizStaff(business.id);
  if (settings.isPending || services.isPending || staff.isPending) return <Loading />;
  const failed = settings.error ?? services.error ?? staff.error;
  if (failed) return <ErrorState code={failed.code} onRetry={() => { void settings.refetch(); void services.refetch(); void staff.refetch(); }} />;
  const existing = id === 'new' ? null : services.data!.find((s) => s.id === id) ?? null;
  if (id !== 'new' && !existing) return <ErrorState code="not_found" />;
  return <ServiceForm key={existing?.id ?? 'new'} settings={settings.data!} staff={staff.data!} existing={existing} />;
}

function ServiceForm({ settings, staff, existing }: { settings: BizSettings; staff: BizStaff[]; existing: BizService | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const backend = useBackend();
  const { business } = useBiz();
  const spa = settings.categorySlug === 'spa';
  // A pet clinic: no same-gender rule (the booker's gender plays no part); a service may be priced by pet size.
  const petClinic = settings.categorySlug === PET_CLINIC;
  const lang = currentLang();
  const sizeText = (n: number | undefined) => (n === undefined ? '' : localDigits(String(n), lang).replace('.', lang === 'ar' ? '٫' : '.'));
  const [bySize, setBySize] = useState(existing?.sizePrices != null);
  const [sizes, setSizes] = useState({
    small: sizeText(existing?.sizePrices?.small), medium: sizeText(existing?.sizePrices?.medium), large: sizeText(existing?.sizePrices?.large),
  });
  const [sectionId, setSectionId] = useState(existing?.sectionId ?? defaultSectionId(settings));
  const [nameAr, setNameAr] = useState(existing?.nameAr ?? '');
  const [nameEn, setNameEn] = useState(existing?.nameEn ?? '');
  const [duration, setDuration] = useState(existing ? String(existing.durationMin) : '30');
  const [buffer, setBuffer] = useState(existing ? String(existing.bufferMin) : '0');
  const [price, setPrice] = useState(existing ? String(existing.price) : '');
  const [sameGender, setSameGender] = useState(existing?.sameGenderStaff ?? spa);
  const [prayer, setPrayer] = useState<boolean | null>(existing ? existing.throughPrayer : null); // null: follow the duration
  const [needsRoom, setNeedsRoom] = useState(existing?.needsRoom ?? false);
  const [homeVisit, setHomeVisit] = useState(existing?.homeVisit ?? false);
  const [staffIds, setStaffIds] = useState<string[]>(existing?.staffIds ?? []);
  const { errors, setErrors, clear, edit, anyFieldError } = useFormErrors<'name' | 'duration' | 'buffer' | 'sizes' | 'price' | 'form'>();
  const saving = useRef(false);
  const save = useBizAction(business.id, (input: Parameters<typeof backend.biz.saveService>[1]) => backend.biz.saveService(business.id, input));
  const remove = useBizAction(business.id, (svcId: string) => backend.biz.deleteService(svcId));
  const setActive = useBizAction(business.id, (v: { svcId: string; active: boolean }) => backend.biz.setServiceActive(v.svcId, v.active));

  const minutes = parseWhole(duration, 5, 720);
  // Spec 7.3: services over 90 minutes may continue through prayer by default.
  const throughPrayer = prayer ?? (minutes !== null && minutes > 90);
  const sectionStaff = staff.filter((m) => m.sectionId === sectionId && (m.active || staffIds.includes(m.id)));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/manage'));

  const submit = async () => {
    if (saving.current) return;
    const e: typeof errors = {};
    if (!nameAr.trim()) e.name = t('errors.name_required');
    if (minutes === null) e.duration = t('bizEd.durationRange');
    const buf = parseWhole(buffer, 0, 120);
    if (buf === null) e.buffer = t('bizEd.bufferRange');
    // Priced by size: all three (each 0 to 10,000), and the price is the lowest; otherwise one price.
    let sizePrices: SizePrices | null = null;
    if (petClinic && bySize) {
      const [small, medium, large] = [sizes.small, sizes.medium, sizes.large].map(parsePrice);
      if (small === null || medium === null || large === null || Math.max(small, medium, large) > SIZE_PRICE_MAX) e.sizes = t('bizEd.sizePricesInvalid');
      else sizePrices = { small, medium, large };
    }
    const amount = sizePrices ? Math.min(sizePrices.small, sizePrices.medium, sizePrices.large) : parsePrice(price);
    if (amount === null && !(petClinic && bySize)) e.price = t('bizEd.priceInvalid');
    setErrors(e);
    if (Object.keys(e).length) return;
    saving.current = true;
    try {
      await save.mutateAsync({
        id: existing?.id, sectionId, nameAr: nameAr.trim(), nameEn: nameEn.trim(), durationMin: minutes as number,
        bufferMin: buf as number, price: amount as number, sameGenderStaff: !petClinic && (spa || sameGender), throughPrayer, needsRoom,
        staffIds: staffIds.filter((s) => sectionStaff.some((m) => m.id === s)),
        // Only while the business offers home visits; otherwise the saved choice is left as it is.
        ...(settings.homeVisits ? { homeVisit } : null),
        // Pet clinics only; elsewhere left out, so saving never touches them.
        ...(petClinic ? { sizePrices } : null),
      });
      back();
    } catch (err) {
      setErrors({ form: errorText(err) });
      saving.current = false;
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={existing ? t('bizEd.editService') : t('bizEd.newService')} />
      <SectionPicker sections={editorSections(settings)} value={sectionId} onChange={(v) => { setSectionId(v); setStaffIds([]); }} fixed={existing !== null} />
      <Field label={t('bizEd.nameAr')} value={nameAr} onChangeText={edit(setNameAr, 'name')} noAutocorrect maxLength={NAME_MAX} error={errors.name} />
      <Field label={t('bizEd.nameEn')} value={nameEn} onChangeText={setNameEn} noAutocorrect maxLength={NAME_MAX} />
      <Field label={t('bizEd.duration')} value={duration} onChangeText={edit(setDuration, 'duration')} keyboardType="number-pad" error={errors.duration} />
      <Field label={t('bizEd.buffer')} value={buffer} onChangeText={edit(setBuffer, 'buffer')} keyboardType="number-pad" error={errors.buffer} />
      {petClinic ? (
        <Toggle label={t('bizEd.sizePrices')} value={bySize} onChange={edit(setBySize, 'sizes', 'price')} hint={t('bizEd.sizePricesHint')} />
      ) : null}
      {petClinic && bySize ? (
        <View style={{ gap: space.sm }}>
          <Field label={t('bizEd.priceSmall')} value={sizes.small} onChangeText={(v) => { clear('sizes'); setSizes({ ...sizes, small: v }); }} keyboardType="decimal-pad" />
          <Field label={t('bizEd.priceMedium')} value={sizes.medium} onChangeText={(v) => { clear('sizes'); setSizes({ ...sizes, medium: v }); }} keyboardType="decimal-pad" />
          <Field label={t('bizEd.priceLarge')} value={sizes.large} onChangeText={(v) => { clear('sizes'); setSizes({ ...sizes, large: v }); }} keyboardType="decimal-pad" />
          {errors.sizes ? <Txt variant="small" color={colors.danger}>{errors.sizes}</Txt> : null}
        </View>
      ) : (
        <Field label={t('bizEd.price')} value={price} onChangeText={edit(setPrice, 'price')} keyboardType="decimal-pad" error={errors.price} />
      )}
      {petClinic ? null : (
        <Toggle label={t('bizEd.sameGender')} value={spa || sameGender} onChange={setSameGender} disabled={spa} hint={spa ? t('bizEd.sameGenderSpa') : undefined} />
      )}
      <Toggle label={t('bizEd.throughPrayer')} value={throughPrayer} onChange={setPrayer} hint={t('bizEd.throughPrayerHint')} />
      <Toggle label={t('bizEd.needsRoom')} value={needsRoom} onChange={setNeedsRoom} />
      {settings.homeVisits ? <Toggle label={t('bizEd.homeVisit')} value={homeVisit} onChange={setHomeVisit} hint={t('bizEd.homeVisitHint')} /> : null}
      <Txt variant="small" muted>{t('bizEd.whoDoesIt')}</Txt>
      {sectionStaff.length === 0 ? <Txt muted>{t('bizEd.noStaffInSection')}</Txt> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {sectionStaff.map((m) => (
            <Chip key={m.id} label={m.name} selected={staffIds.includes(m.id)}
              onPress={() => setStaffIds(staffIds.includes(m.id) ? staffIds.filter((x) => x !== m.id) : [...staffIds, m.id])} />
          ))}
        </View>
      )}
      {errors.form ? <Txt color={colors.danger}>{errors.form}</Txt> : null}
      <CheckAbove show={anyFieldError} />
      <Button label={t('bizEd.save')} loading={save.isPending} onPress={() => void submit()} />
      {existing ? (
        <EditorActions
          active={existing.active}
          remove={() => remove.mutateAsync(existing.id)}
          setActive={(active) => setActive.mutateAsync({ svcId: existing.id, active })}
          onRemoved={back}
        />
      ) : null}
    </Screen>
  );
}
