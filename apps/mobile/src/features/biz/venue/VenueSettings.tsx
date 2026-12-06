import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { VenueConfig } from '@/data/bizTypes';
import { AMENITIES, VENUE_TYPES, type Amenity, type VenueSection, type VenueType } from '@/data/types';
import { VENUE_LIMITS, type VenueOverride } from '@/data/venue';
import { amenityText, endsNextDay, sar, sectionText, termsVersionText, venueTypeText, wallRange, addonPriceText } from '@/features/venue/venueText';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { listText } from '@/i18n/listText';
import { dualDate } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizStaff, useSiteVisits, useVenueConfig } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { space, useTheme } from '@/theme/tokens';
import { Button, ErrorState, Field, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { parseWhole } from '../editors/numbers';
import { Block, CheckChip, SettingsRow } from './parts';

/** A dated price's dates, in both calendars: one day, or from–to. */
export function overrideDates(o: Pick<VenueOverride, 'startsOn' | 'endsOn'>, hijriFirst: boolean): string {
  const lang = currentLang();
  return o.startsOn === o.endsOn ? dualDate(o.startsOn, lang, hijriFirst)
    : t('bizVenue.dates', { from: dualDate(o.startsOn, lang, hijriFirst), to: dualDate(o.endsOn, lang, hijriFirst) });
}
/** Which session and section a dated price is for. */
export function overrideScope(o: Pick<VenueOverride, 'sessionId' | 'sectionId'>, c: Pick<VenueConfig, 'sessions' | 'sections'>): string {
  const session = c.sessions.find((s) => s.id === o.sessionId);
  const section = c.sections.find((s) => s.id === o.sectionId);
  return t('bizVenue.overrideScope', {
    session: session ? localName(session.nameAr, session.nameEn, currentLang()) : t('bizVenue.allSessions'),
    section: section ? sectionText(section.gender) : t('bizVenue.allSections'),
  });
}

function Details({ config }: { config: VenueConfig }) {
  const { colors } = useTheme();
  const backend = useBackend();
  const { business } = useBiz();
  const [type, setType] = useState<VenueType | ''>(config.venueType ?? '');
  const [amenities, setAmenities] = useState<Amenity[]>(config.amenities);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const save = useBizAction(business.id, () => backend.biz.saveVenueDetails(business.id, { venueType: type || null, amenities }));
  const toggle = (a: Amenity) => { setNote(null); setAmenities((list) => (list.includes(a) ? list.filter((x) => x !== a) : [...list, a])); };
  const submit = async () => {
    setNote(null);
    try {
      await save.mutateAsync(undefined);
      setNote({ text: t('bizVenue.saved'), ok: true });
    } catch (e) {
      setNote({ text: errorText(e), ok: false });
    }
  };
  return (
    <Block title={t('bizVenue.details')}>
      <Segmented<VenueType | ''> label={t('bizVenue.type')} options={VENUE_TYPES.map((v) => ({ value: v, label: venueTypeText(v) }))}
        value={type} onChange={(v) => { setNote(null); setType(v); }} />
      <Txt variant="small" muted>{t('bizVenue.amenities')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {AMENITIES.map((a) => <CheckChip key={a} label={amenityText(a)} checked={amenities.includes(a)} onPress={() => toggle(a)} />)}
      </View>
      {note ? <Txt color={note.ok ? colors.primary : colors.danger}>{note.text}</Txt> : null}
      <Button label={t('bizVenue.saveDetails')} variant="secondary" loading={save.isPending} onPress={() => void submit()} />
    </Block>
  );
}

function Capacity({ section }: { section: VenueSection }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const { business } = useBiz();
  const [value, setValue] = useState(section.capacity === null ? '' : localDigits(String(section.capacity), lang));
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const save = useBizAction(business.id, (n: number) => backend.biz.saveVenueCapacity(section.id, n));
  const submit = async () => {
    const n = parseWhole(value, 1, VENUE_LIMITS.capacityMax);
    if (n === null) { setNote({ text: t('bizVenue.capacityInvalid'), ok: false }); return; }
    setNote(null);
    try {
      await save.mutateAsync(n);
      setNote({ text: t('bizVenue.saved'), ok: true });
    } catch (e) {
      setNote({ text: errorText(e), ok: false });
    }
  };
  return (
    <View style={{ gap: space.xs }}>
      <Field label={t('bizVenue.capacityOf', { section: sectionText(section.gender) })} value={value} onChangeText={(v) => { setNote(null); setValue(v); }}
        keyboardType="number-pad" maxLength={4} />
      {note ? <Txt variant="small" color={note.ok ? colors.primary : colors.danger}>{note.text}</Txt> : null}
      <Button label={t('bizVenue.saveCapacity')} variant="secondary" loading={save.isPending} onPress={() => void submit()} />
    </View>
  );
}

/** «مفعّلة، ٣٠ دقيقة» or «غير مفعّلة». */
export function siteVisitsLine(on: boolean, minutes: number): string {
  return on ? t('bizVisit.rowOn', { minutes: t('bizVisit.minutes', { n: localDigits(String(minutes), currentLang()) }) }) : t('bizVisit.rowOff');
}

/** Site visits (0043): on or off, the length and who receives visitors; left out where there are none to set (before 0043). */
function SiteVisitsBlock({ businessId }: { businessId: string }) {
  const router = useRouter();
  const visits = useSiteVisits(businessId);
  const staff = useBizStaff(businessId);
  if (!visits.data?.supported) return null;
  const { on, minutes, staffIds } = visits.data;
  const names = listText((staff.data ?? []).filter((m) => staffIds.includes(m.id)).map((m) => m.name));
  return (
    <Block title={t('bizVisit.title')} hint={t('bizVisit.hint')}>
      <SettingsRow title={siteVisitsLine(on, minutes)} details={[on ? names || null : null]} onPress={() => router.push('/biz/site-visits')} />
    </Block>
  );
}

/** Route /biz/venue (owner): the venue's type and amenities, capacity per section, sessions and prices, dated prices, add-ons, terms. */
export function VenueSettings() {
  const router = useRouter();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const { business } = useBiz();
  const config = useVenueConfig(business.id);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/manage'));
  const open = (pathname: '/biz/venue-session/[id]' | '/biz/venue-override/[id]' | '/biz/venue-addon/[id]', id: string) =>
    router.push({ pathname, params: { id } });
  const addButton = (pathname: Parameters<typeof open>[0]) => <Button label={t('bizEd.add')} variant="secondary" onPress={() => open(pathname, 'new')} />;

  if (config.isPending) return <Loading />;
  if (config.isLoadingError) return <Screen><Button label={t('bizCal.back')} variant="secondary" onPress={back} /><ErrorState code={config.error.code} onRetry={() => void config.refetch()} /></Screen>;
  const c = config.data;

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t('bizVenue.title')} subtitle={localName(business.nameAr, business.nameEn, lang)} />
      <Details config={c} />

      <Block title={t('bizVenue.capacity')} hint={t('bizVenue.capacityHint')}>
        {c.sections.map((s) => <Capacity key={s.id} section={s} />)}
      </Block>

      <Block title={t('bizVenue.sessions')} hint={t('bizVenue.sessionsHint')} action={addButton('/biz/venue-session/[id]')}>
        {c.sessions.length === 0 ? <Txt muted>{t('bizVenue.noSessions')}</Txt> : null}
        {c.sessions.map((s) => (
          <SettingsRow key={s.id} title={localName(s.nameAr, s.nameEn, lang)} inactive={!s.active} onPress={() => open('/biz/venue-session/[id]', s.id)}
            details={[wallRange(s.start, s.end), endsNextDay(s.start, s.end) ? t('venue.nextDay') : null,
              s.fromPrice !== null ? t('venue.from', { price: sar(s.fromPrice) }) : t('bizVenue.noPrice')]} />
        ))}
      </Block>

      <Block title={t('bizVenue.overrides')} hint={t('bizVenue.overridesHint')} action={addButton('/biz/venue-override/[id]')}>
        {c.overrides.length === 0 ? <Txt muted>{t('bizVenue.noOverrides')}</Txt> : null}
        {c.overrides.map((o) => (
          <SettingsRow key={o.id} title={o.label || overrideDates(o, hijriFirst)} onPress={() => open('/biz/venue-override/[id]', o.id)}
            details={[o.label ? overrideDates(o, hijriFirst) : null, overrideScope(o, c), o.closed ? t('bizVenue.closedLine') : sar(o.price ?? 0)]} />
        ))}
      </Block>

      <Block title={t('bizVenue.addons')} action={addButton('/biz/venue-addon/[id]')}>
        {c.addons.length === 0 ? <Txt muted>{t('bizVenue.noAddons')}</Txt> : null}
        {c.addons.map((a) => (
          <SettingsRow key={a.id} title={localName(a.nameAr, a.nameEn, lang)} inactive={!a.active} onPress={() => open('/biz/venue-addon/[id]', a.id)}
            details={[addonPriceText(a.price, a.perGuest)]} />
        ))}
      </Block>

      <Block title={t('bizVenue.terms')}>
        <SettingsRow title={c.terms ? t('bizVenue.termsCurrent', { version: termsVersionText(c.terms.version) }) : t('bizVenue.termsNone')}
          onPress={() => router.push('/biz/venue-terms')} />
      </Block>

      <SiteVisitsBlock businessId={business.id} />
    </Screen>
  );
}
