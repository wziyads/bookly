import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';

import { cleanLicence, identityLocked as isIdentityLocked, VET_LICENCE, type BizSettings, type SettingsPatch } from '@/data/bizTypes';
import { HOME_VISIT_CATEGORIES, PET_CLINIC } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { pastedPair } from '@/lib/coords';
import { localDigits, toLatinDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { mapsUrl } from '@/lib/maps';
import { localName, NAME_MAX } from '@/lib/names';
import { normalizeSaPhone } from '@/lib/phone';
import { useFormErrors } from '@/lib/useFormErrors';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizSettings } from '@/state/bizQueries';
import { useCategories, useCities } from '@/state/queries';
import { useDeviceLocation } from '@/state/useDeviceLocation';
import { Banner } from '@/theme/Banner';
import { space, useTheme } from '@/theme/tokens';
import { Toggle } from '@/theme/Toggle';
import { Button, Card, CheckAbove, Chip, ErrorState, ErrorText, Field, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { parsePrice, parseWhole } from '../editors/numbers';

const INTERVALS = [5, 10, 15, 20, 30, 60];
/** Only event services may take group bookings (spec 8.4). */
const GROUP_CATEGORY = 'event_service';
/** The error a typed setting shows under its field, where it is not named like the field. */
const ERROR_OF: Record<string, string> = { prayerMinutes: 'prayer', jumuahMinutes: 'jumuah', minNotice: 'notice', maxDays: 'days', cancelHours: 'hours' };
/** A reading this many metres off or more (the phone gives only an approximate place) is no address for a business. */
const ROUGH_M = 200;
const localPhone = (p: string | null) => (p && /^\+9665\d{8}$/.test(p) ? `0${p.slice(4)}` : p ?? '');
/** A typed coordinate ("26.33", "٢٦٫٣٣", "-1") inside ±limit; '' means none; undefined means not a number. */
function parseCoord(s: string, limit: number): number | null | undefined {
  const v = toLatinDigits(s).trim().replace('٫', '.');
  if (v === '') return null;
  if (!/^-?\d+(\.\d+)?$/.test(v)) return undefined;
  const n = Number(v);
  return Math.abs(n) <= limit ? n : undefined;
}

export function Settings() {
  const { business } = useBiz();
  const settings = useBizSettings(business.id);
  if (settings.isPending) return <Loading />;
  if (settings.isLoadingError) return <ErrorState code={settings.error.code} onRetry={() => void settings.refetch()} />;
  return <SettingsForm key={business.id} initial={settings.data} />;
}

function Fixed({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Txt variant="small" muted>{label}</Txt>
      <Txt style={{ writingDirection: /^[\d+]/.test(value) ? 'ltr' : undefined }}>{value}</Txt>
    </View>
  );
}

function SettingsForm({ initial }: { initial: BizSettings }) {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const enText = backend.capabilities.enText;
  const { business } = useBiz();
  const categories = useCategories();
  const cities = useCities();
  const [f, setF] = useState({
    nameAr: initial.nameAr, cr: initial.crNumber,
    nameEn: initial.nameEn, description: initial.description, descriptionEn: initial.descriptionEn, district: initial.district,
    districtEn: initial.districtEn, address: initial.address,
    phone: localPhone(initial.phone), lat: initial.lat === null ? '' : String(initial.lat), lng: initial.lng === null ? '' : String(initial.lng),
    prayerMinutes: String(initial.prayerMinutes), jumuahMinutes: String(initial.jumuahMinutes), minNotice: String(initial.minNoticeMin),
    maxDays: String(initial.maxDaysAhead), cancelHours: String(initial.cancelFreeHours),
    homeRadius: String(initial.homeRadiusKm), homeFee: String(initial.homeFee), homeTravel: String(initial.homeTravelMin),
  });
  const homeAllowed = HOME_VISIT_CATEGORIES.includes(initial.categorySlug);
  const [homeVisits, setHomeVisits] = useState(initial.homeVisits);
  const groupAllowed = initial.categorySlug === GROUP_CATEGORY;
  const [groupBookings, setGroupBookings] = useState(initial.groupBookings);
  // A pet clinic's licence, the Arabic name and CR: the owner corrects them while pending or rejected (a rejection's usual
  // reason); once approved, and while suspended, they are shown, fixed.
  const petClinic = initial.categorySlug === PET_CLINIC;
  const identityLocked = isIdentityLocked(initial.status);
  const licenceLocked = identityLocked;
  const [licence, setLicence] = useState(initial.vetLicence ?? '');
  const [closesForPrayer, setClosesForPrayer] = useState(initial.closesForPrayer);
  const [interval, setInterval] = useState(initial.slotIntervalMin);
  const [hidePhotos, setHidePhotos] = useState(initial.hideStaffPhotos);
  const { errors, setErrors, clear, anyFieldError } = useFormErrors<string>();
  const [saved, setSaved] = useState(false);
  const saving = useRef(false);
  const save = useBizAction(business.id, (patch: SettingsPatch) => backend.biz.updateSettings(business.id, patch));
  const set = (k: keyof typeof f) => (v: string) => { setSaved(false); clear(ERROR_OF[k] ?? k); setF({ ...f, [k]: v }); };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/manage'));

  // The location: from the phone when the owner stands in the business, or typed or pasted. Saved with the rest of the page.
  const [here, setHere] = useState<'set' | 'rough' | null>(null);
  const setCoords = (lat: string, lng: string) => { setSaved(false); clear('lat'); clear('lng'); setF((cur) => ({ ...cur, lat, lng })); };
  const { state: locating, locate } = useDeviceLocation((lat, lng, accuracy) => {
    const rough = accuracy === null || accuracy >= ROUGH_M;
    setHere(rough ? 'rough' : 'set');
    if (!rough) setCoords(String(Number(lat.toFixed(6))), String(Number(lng.toFixed(6))));
  }, { exact: true });
  const typeCoord = (k: 'lat' | 'lng') => (v: string) => {
    setHere(null);
    const pair = pastedPair(f[k], v);
    if (pair) setCoords(...pair); else set(k)(v);
  };
  const [shownLat, shownLng] = [parseCoord(f.lat, 90), parseCoord(f.lng, 180)];
  const onMap = typeof shownLat === 'number' && typeof shownLng === 'number' ? mapsUrl(shownLat, shownLng, initial.nameAr) : null;

  const submit = async () => {
    if (saving.current) return;
    const e: typeof errors = {};
    const prayer = parseWhole(f.prayerMinutes, 10, 60);
    if (prayer === null) e.prayer = t('bizSet.prayerRange');
    const jumuah = parseWhole(f.jumuahMinutes, 30, 120);
    if (jumuah === null) e.jumuah = t('bizSet.jumuahRange');
    const notice = parseWhole(f.minNotice, 0, 10_080);
    if (notice === null) e.notice = t('bizSet.noticeRange');
    const days = parseWhole(f.maxDays, 1, 365);
    if (days === null) e.days = t('bizSet.daysRange');
    const hours = parseWhole(f.cancelHours, 0, 720);
    if (hours === null) e.hours = t('bizSet.hoursRange');
    const lat = parseCoord(f.lat, 90);
    if (lat === undefined) e.lat = t('bizSet.latRange');
    const lng = parseCoord(f.lng, 180);
    if (lng === undefined) e.lng = t('bizSet.lngRange');
    if (f.phone.trim() && !normalizeSaPhone(f.phone)) e.phone = t('errors.invalid_phone');
    if (f.nameEn.trim().length > NAME_MAX) e.nameEn = t('errors.too_long');
    const nameChanged = !identityLocked && f.nameAr.trim() !== initial.nameAr;
    if (nameChanged && !f.nameAr.trim()) e.nameAr = t('errors.name_required');
    else if (nameChanged && f.nameAr.trim().length > NAME_MAX) e.nameAr = t('errors.too_long');
    const crClean = toLatinDigits(f.cr).replace(/\s/g, '');
    const crChanged = !identityLocked && crClean !== initial.crNumber;
    if (crChanged && !/^\d{10}$/.test(crClean)) e.cr = t('errors.bad_cr');
    const licenceChanged = petClinic && !licenceLocked && cleanLicence(licence) !== (initial.vetLicence ?? '');
    if (licenceChanged && !VET_LICENCE.test(cleanLicence(licence))) e.licence = t('errors.invalid_licence');
    // Home visits: only for the categories that may offer them; the numbers only matter while they are on.
    let home: SettingsPatch = {};
    if (homeAllowed && homeVisits) {
      const radius = parseWhole(f.homeRadius, 1, 50);
      if (radius === null) e.homeRadius = t('bizSet.homeRadiusRange');
      const fee = parsePrice(f.homeFee);
      if (fee === null || fee > 500) e.homeFee = t('bizSet.homeFeeRange');
      const travel = parseWhole(f.homeTravel, 0, 120);
      if (travel === null) e.homeTravel = t('bizSet.homeTravelRange');
      // Without the business's location no home time can be offered (the customer would find none).
      if (lat === null) e.lat = t('bizSet.homeLocationRequired');
      if (lng === null) e.lng = t('bizSet.homeLocationRequired');
      home = { homeVisits: true, homeRadiusKm: radius as number, homeFee: fee as number, homeTravelMin: travel as number };
    } else if (homeAllowed) {
      home = { homeVisits: false };
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    saving.current = true;
    try {
      await save.mutateAsync({
        nameEn: f.nameEn.trim(), description: f.description.trim(), district: f.district.trim(), address: f.address.trim(),
        // The English text only where the backend can store it (0063).
        ...(enText ? { descriptionEn: f.descriptionEn.trim(), districtEn: f.districtEn.trim() } : null),
        phone: f.phone.trim() ? (normalizeSaPhone(f.phone) as string) : null, lat: lat as number | null, lng: lng as number | null,
        closesForPrayer, prayerMinutes: prayer as number, jumuahMinutes: jumuah as number, slotIntervalMin: interval,
        minNoticeMin: notice as number, maxDaysAhead: days as number, cancelFreeHours: hours as number, hideStaffPhotos: hidePhotos,
        ...home,
        // Sent only once changed, so saving other settings never depends on group bookings being available.
        ...(groupAllowed && groupBookings !== initial.groupBookings ? { groupBookings } : null),
        ...(nameChanged ? { nameAr: f.nameAr.trim() } : null),
        ...(crChanged ? { crNumber: crClean } : null),
        ...(licenceChanged ? { vetLicence: cleanLicence(licence) } : null),
      });
      setSaved(true);
    } catch (err) {
      const code = toAppError(err).code;
      setErrors(code === 'invalid_phone' ? { phone: errorText(err) } : code === 'invalid_licence' ? { licence: errorText(err) }
        : code === 'bad_cr' ? { cr: errorText(err) } : code === 'name_required' ? { nameAr: errorText(err) }
          : { form: errorText(err) });
    } finally {
      saving.current = false;
    }
  };

  const category = categories.data?.find((c) => c.slug === initial.categorySlug);
  const city = cities.data?.find((c) => c.id === initial.cityId);
  const servesLabel = initial.serves === 'men' ? t('biz.reg.servesMen') : initial.serves === 'women' ? t('biz.reg.servesWomen') : t('biz.reg.servesBoth');

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t('bizSet.title')} />
      <Card>
        {identityLocked ? <Fixed label={t('bizSet.nameAr')} value={initial.nameAr} /> : null}
        {identityLocked ? <Fixed label={t('bizSet.cr')} value={initial.crNumber} /> : null}
        {petClinic && licenceLocked ? <Fixed label={t('bizSet.licence')} value={initial.vetLicence ?? ''} /> : null}
        <Fixed label={t('bizSet.category')} value={category ? localName(category.nameAr, category.nameEn, lang) : ''} />
        <Fixed label={t('bizSet.city')} value={city ? localName(city.nameAr, city.nameEn, lang) : ''} />
        <Fixed label={t('bizSet.serves')} value={servesLabel} />
        <Txt variant="small" muted>{t('bizSet.fixed')}</Txt>
      </Card>
      {!identityLocked ? (
        <>
          <Field label={t('bizSet.nameAr')} value={f.nameAr} onChangeText={set('nameAr')} noAutocorrect maxLength={NAME_MAX + 20} error={errors.nameAr} />
          <Field label={t('bizSet.cr')} value={f.cr} onChangeText={set('cr')} noAutocorrect keyboardType="number-pad" style={{ writingDirection: 'ltr' }} error={errors.cr} />
        </>
      ) : null}
      {petClinic && !licenceLocked ? (
        <View style={{ gap: space.xs }}>
          <Field label={t('bizSet.licence')} value={licence} onChangeText={(v) => { setSaved(false); clear('licence'); setLicence(v); }} autoCapitalize="characters"
            noAutocorrect maxLength={40} style={{ writingDirection: 'ltr' }} error={errors.licence} />
          <Txt variant="small" muted>{t('bizSet.licenceHint')}</Txt>
        </View>
      ) : null}

      <Txt variant="heading">{t('bizSet.about')}</Txt>
      <Field label={t('bizSet.nameEn')} value={f.nameEn} onChangeText={set('nameEn')} noAutocorrect error={errors.nameEn} />
      <Field label={t('bizSet.description')} value={f.description} onChangeText={set('description')} multiline maxLength={1000} />
      {enText ? (
        <View style={{ gap: space.xs }}>
          <Field label={t('bizSet.descriptionEn')} value={f.descriptionEn} onChangeText={set('descriptionEn')} multiline maxLength={1000} />
          <Txt variant="small" muted>{t('bizSet.enTextHint')}</Txt>
        </View>
      ) : null}
      <Field label={t('bizSet.district')} value={f.district} onChangeText={set('district')} />
      {enText ? (
        <View style={{ gap: space.xs }}>
          <Field label={t('bizSet.districtEn')} value={f.districtEn} onChangeText={set('districtEn')} noAutocorrect />
          <Txt variant="small" muted>{t('bizSet.enTextHint')}</Txt>
        </View>
      ) : null}
      <Field label={t('bizSet.address')} value={f.address} onChangeText={set('address')} />
      <Field label={t('bizSet.phone')} value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" style={{ writingDirection: 'ltr' }} error={errors.phone} />

      <Txt variant="heading">{t('bizSet.location')}</Txt>
      <Button label={t('bizSet.useHere')} variant="secondary" loading={locating === 'busy'} onPress={() => { setHere(null); void locate(); }} />
      {locating === 'denied' ? (
        <>
          <ErrorText text={t('bizSet.hereDenied')} />
          <Button label={t('booking.openSettings')} variant="secondary" onPress={() => void Linking.openSettings().catch(() => {})} />
        </>
      ) : locating === 'failed' ? <ErrorText text={t('booking.locationFailed')} />
        : here === 'rough' ? <ErrorText text={t('bizSet.hereRough')} />
          : here === 'set' ? <Txt color={colors.primary}>{t('bizSet.hereSet')}</Txt> : null}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}><Field label={t('bizSet.lat')} value={f.lat} onChangeText={typeCoord('lat')} keyboardType="numbers-and-punctuation" style={{ writingDirection: 'ltr' }} error={errors.lat} /></View>
        <View style={{ flex: 1 }}><Field label={t('bizSet.lng')} value={f.lng} onChangeText={typeCoord('lng')} keyboardType="numbers-and-punctuation" style={{ writingDirection: 'ltr' }} error={errors.lng} /></View>
      </View>
      {onMap ? <Button label={t('bizSet.showMap')} variant="secondary" onPress={() => void Linking.openURL(onMap).catch(() => {})} /> : null}
      <Txt variant="small" muted>{t('bizSet.locationHint')}</Txt>

      <Txt variant="heading">{t('bizSet.prayer')}</Txt>
      <Toggle label={t('bizSet.closesForPrayer')} value={closesForPrayer} onChange={(v) => { setSaved(false); setClosesForPrayer(v); }} />
      <Field label={t('bizSet.prayerMinutes')} value={f.prayerMinutes} onChangeText={set('prayerMinutes')} keyboardType="number-pad" error={errors.prayer} />
      <Field label={t('bizSet.jumuahMinutes')} value={f.jumuahMinutes} onChangeText={set('jumuahMinutes')} keyboardType="number-pad" error={errors.jumuah} />

      <Txt variant="heading">{t('bizSet.booking')}</Txt>
      <Txt variant="small" muted>{t('bizSet.interval')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {INTERVALS.map((n) => <Chip key={n} label={localDigits(String(n), lang)} selected={interval === n} onPress={() => { setSaved(false); setInterval(n); }} />)}
      </View>
      <Field label={t('bizSet.minNotice')} value={f.minNotice} onChangeText={set('minNotice')} keyboardType="number-pad" error={errors.notice} />
      <Field label={t('bizSet.maxDays')} value={f.maxDays} onChangeText={set('maxDays')} keyboardType="number-pad" error={errors.days} />
      <Field label={t('bizSet.cancelHours')} value={f.cancelHours} onChangeText={set('cancelHours')} keyboardType="number-pad" error={errors.hours} />
      <Toggle label={t('bizSet.hidePhotos')} value={hidePhotos} onChange={(v) => { setSaved(false); setHidePhotos(v); }} />

      {homeAllowed ? (
        <>
          <Txt variant="heading">{t('bizSet.homeVisits')}</Txt>
          <Toggle label={t('bizSet.homeVisitsOn')} value={homeVisits} onChange={(v) => { setSaved(false); setHomeVisits(v); }} hint={t('bizSet.homeVisitsHint')} />
          {homeVisits ? (
            <>
              {f.lat.trim() === '' || f.lng.trim() === '' ? <Txt color={colors.danger}>{t('bizSet.homeNeedsLocation')}</Txt> : null}
              <Field label={t('bizSet.homeRadius')} value={f.homeRadius} onChangeText={set('homeRadius')} keyboardType="number-pad" error={errors.homeRadius} />
              <Txt variant="small" muted>{t('bizSet.homeRadiusHint')}</Txt>
              <Field label={t('bizSet.homeFee')} value={f.homeFee} onChangeText={set('homeFee')} keyboardType="decimal-pad" error={errors.homeFee} />
              <Field label={t('bizSet.homeTravel')} value={f.homeTravel} onChangeText={set('homeTravel')} keyboardType="number-pad" error={errors.homeTravel} />
            </>
          ) : null}
        </>
      ) : null}

      {groupAllowed ? (
        <>
          <Txt variant="heading">{t('bizSet.groupBookings')}</Txt>
          <Toggle label={t('bizSet.groupBookingsOn')} value={groupBookings} onChange={(v) => { setSaved(false); setGroupBookings(v); }} hint={t('bizSet.groupBookingsHint')} />
        </>
      ) : null}

      {errors.form ? <ErrorText text={errors.form} /> : null}
      {saved ? <Txt color={colors.primary}>{t('bizSet.saved')}</Txt> : null}
      <CheckAbove show={anyFieldError} />
      <Button label={t('bizSet.save')} loading={save.isPending} onPress={() => void submit()} />
    </Screen>
  );
}
