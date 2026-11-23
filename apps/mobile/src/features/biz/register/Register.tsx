import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { cleanLicence, VET_LICENCE } from '@/data/bizTypes';
import { PET_CLINIC, type Serves } from '@/data/types';
import { BARBER_PRESETS } from '@/data/presets';
import { SignInPrompt } from '@/features/bookings/SignInPrompt';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { toLatinDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { localName, NAME_MAX } from '@/lib/names';
import { normalizeSaPhone } from '@/lib/phone';
import { useFormErrors, type FormErrors } from '@/lib/useFormErrors';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { bqk } from '@/state/bizQueries';
import { useMode } from '@/state/mode';
import { useCategories, useCities } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { space, useTheme } from '@/theme/tokens';
import { Toggle } from '@/theme/Toggle';
import { Button, CheckAbove, Chip, Field, Screen, Txt } from '@/theme/ui';

type FieldKey = 'name' | 'category' | 'city' | 'serves' | 'cr' | 'licence' | 'phone' | 'form';

const localPhone = (p: string | null) => (p && /^\+9665\d{8}$/.test(p) ? `0${p.slice(4)}` : p ?? '');
const cleanCr = (s: string) => toLatinDigits(s).replace(/\s/g, '');

function Choice({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{label}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{children}</View>
      {error ? <Txt variant="small" color={colors.danger}>{error}</Txt> : null}
    </View>
  );
}

export function Register() {
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const backend = useBackend();
  const { status, profile } = useAuth();
  const { enterBusiness } = useMode();
  const categories = useCategories();
  const cities = useCities();
  const lang = currentLang();

  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [cityId, setCityId] = useState<string | null>(null);
  const [serves, setServes] = useState<Serves | null>(null);
  const [cr, setCr] = useState('');
  const [licence, setLicence] = useState('');
  const [district, setDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState(localPhone(profile?.phone ?? null));
  const [presets, setPresets] = useState(true);
  const { errors, setErrors, clear, edit, anyFieldError } = useFormErrors<FieldKey>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false); // set at once, so two presses in one tick register once
  const back = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

  if (status !== 'ready') return <SignInPrompt returnTo="/biz/register" title={t('biz.reg.title')} />;
  // A pet clinic gives its veterinary licence and serves everyone (no sections to choose).
  const petClinic = category === PET_CLINIC;

  const check = (): FormErrors<FieldKey> => {
    const e: FormErrors<FieldKey> = {};
    const name = nameAr.trim();
    if (!name) e.name = t('errors.name_required');
    else if (name.length > NAME_MAX || nameEn.trim().length > NAME_MAX) e.name = t('errors.too_long');
    if (!category) e.category = t('biz.reg.categoryRequired');
    if (!cityId) e.city = t('biz.reg.cityRequired');
    if (!serves && !petClinic) e.serves = t('biz.reg.servesRequired');
    if (!/^\d{10}$/.test(cleanCr(cr))) e.cr = t('errors.bad_cr');
    if (petClinic && !VET_LICENCE.test(cleanLicence(licence))) e.licence = t('errors.invalid_licence');
    if (phone.trim() && !normalizeSaPhone(phone)) e.phone = t('errors.invalid_phone');
    return e;
  };

  const addPresets = async (businessId: string) => {
    if ((await backend.biz.listServices(businessId)).length > 0) return; // demo mode fills its own sample
    const men = (await backend.biz.getSettings(businessId)).sections.find((s) => s.gender === 'male');
    if (!men) return;
    for (const p of BARBER_PRESETS) {
      await backend.biz.saveService(businessId, {
        sectionId: men.id, nameAr: p.nameAr, nameEn: p.nameEn, durationMin: p.durationMin, bufferMin: 0, price: p.price,
        sameGenderStaff: false, throughPrayer: false, needsRoom: false, staffIds: [],
      });
    }
  };

  const submit = async () => {
    if (sending.current) return;
    const found = check();
    setErrors(found);
    if (Object.keys(found).length) return;
    sending.current = true;
    setBusy(true);
    try {
      const id = await backend.biz.registerBusiness({
        nameAr: nameAr.trim(), nameEn: nameEn.trim(), categorySlug: category as string, cityId: cityId as string,
        serves: petClinic ? 'both' : serves as Serves, crNumber: cleanCr(cr), district: district.trim(), address: address.trim(),
        phone: phone.trim() ? (normalizeSaPhone(phone) as string) : '',
        ...(petClinic ? { vetLicence: cleanLicence(licence) } : null),
      });
      if (presets && category === 'barber') {
        try { await addPresets(id); } catch { /* the owner can add services in Manage */ }
      }
      await qc.invalidateQueries({ queryKey: bqk.mine });
      await enterBusiness(id);
      router.replace('/calendar');
    } catch (err) {
      const code = toAppError(err).code;
      const key: FieldKey = code === 'bad_cr' ? 'cr' : code === 'invalid_phone' ? 'phone' : code === 'invalid_licence' ? 'licence'
        : code === 'name_required' || code === 'too_long' ? 'name' : 'form';
      setErrors({ [key]: errorText(err) });
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen scroll>
      <Button label={t('biz.reg.back')} variant="secondary" onPress={back} />
      <Banner title={t('biz.reg.title')} />
      <Txt muted>{t('biz.reg.intro')}</Txt>
      <Field label={t('biz.reg.nameAr')} value={nameAr} onChangeText={edit(setNameAr, 'name')} noAutocorrect maxLength={NAME_MAX + 20} error={errors.name} />
      <Field label={t('biz.reg.nameEn')} value={nameEn} onChangeText={edit(setNameEn, 'name')} noAutocorrect maxLength={NAME_MAX + 20} />
      <Choice label={t('biz.reg.category')} error={errors.category}>
        {(categories.data ?? []).map((c) => (
          <Chip key={c.slug} label={localName(c.nameAr, c.nameEn, lang)} selected={category === c.slug} onPress={() => { clear('category'); setCategory(c.slug); }} />
        ))}
      </Choice>
      <Choice label={t('biz.reg.city')} error={errors.city}>
        {(cities.data ?? []).map((c) => (
          <Chip key={c.id} label={localName(c.nameAr, c.nameEn, lang)} selected={cityId === c.id} onPress={() => { clear('city'); setCityId(c.id); }} />
        ))}
      </Choice>
      {petClinic ? <Txt variant="small" muted>{t('biz.reg.petServesAll')}</Txt> : (
        <>
          <Choice label={t('biz.reg.serves')} error={errors.serves}>
            {(['men', 'women', 'both'] as const).map((s) => (
              <Chip key={s} label={t(`biz.reg.serves${s[0].toUpperCase()}${s.slice(1)}`)} selected={serves === s} onPress={() => { clear('serves'); setServes(s); }} />
            ))}
          </Choice>
          <Txt variant="small" muted>{t('biz.reg.servesNote')}</Txt>
        </>
      )}
      <Field label={t('biz.reg.cr')} placeholder={t('biz.reg.crHint')} value={cr} onChangeText={edit(setCr, 'cr')} noAutocorrect keyboardType="number-pad"
        style={{ writingDirection: 'ltr' }} error={errors.cr} />
      {petClinic ? (
        <View style={{ gap: space.xs }}>
          <Field label={t('biz.reg.licence')} placeholder="VET-2024/118" value={licence} onChangeText={edit(setLicence, 'licence')} autoCapitalize="characters"
            noAutocorrect maxLength={40} style={{ writingDirection: 'ltr' }} error={errors.licence} />
          <Txt variant="small" muted>{t('biz.reg.licenceHint')}</Txt>
        </View>
      ) : null}
      <Field label={t('biz.reg.district')} value={district} onChangeText={setDistrict} />
      <Field label={t('biz.reg.address')} value={address} onChangeText={setAddress} />
      <Field label={t('biz.reg.phone')} value={phone} onChangeText={edit(setPhone, 'phone')} keyboardType="phone-pad" style={{ writingDirection: 'ltr' }}
        error={errors.phone} />
      {category === 'barber' ? (
        <Toggle label={t('biz.reg.presets')} hint={t('biz.reg.presetsHint')} value={presets} onChange={setPresets} />
      ) : null}
      {errors.form ? <Txt color={colors.danger}>{errors.form}</Txt> : null}
      <CheckAbove show={anyFieldError} />
      <Button label={t('biz.reg.submit')} onPress={() => void submit()} loading={busy} />
    </Screen>
  );
}
