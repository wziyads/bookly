import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import type { VenueConfig } from '@/data/bizTypes';
import type { VenueSession } from '@/data/types';
import { endsNextDay, VENUE_LIMITS } from '@/data/venue';
import { sectionText } from '@/features/venue/venueText';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { parseTime } from '@/lib/shifts';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useVenueConfig } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { TimeField } from '@/theme/TimeField';
import { Toggle } from '@/theme/Toggle';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, CheckAbove, ErrorState, Field, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { parsePrice } from '../editors/numbers';

type PriceText = { weekday: string; weekend: string };

/** Route /biz/venue-session/[id] ('new' adds one): a session's names and times, whether it is open, and its prices per section. */
export function VenueSessionEditor() {
  const { business } = useBiz();
  const { id } = useLocalSearchParams<{ id: string }>();
  const config = useVenueConfig(business.id);
  if (config.isPending) return <Loading />;
  if (config.isError) return <ErrorState code={config.error.code} onRetry={() => void config.refetch()} />;
  const existing = id === 'new' ? null : config.data.sessions.find((s) => s.id === id) ?? null;
  if (id !== 'new' && !existing) return <ErrorState code="not_found" />;
  return <SessionForm key={existing?.id ?? 'new'} config={config.data} existing={existing} />;
}

function SessionForm({ config, existing }: { config: VenueConfig; existing: VenueSession | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const { business } = useBiz();
  const digits = (n: number) => localDigits(String(n), lang);
  const [nameAr, setNameAr] = useState(existing?.nameAr ?? '');
  const [nameEn, setNameEn] = useState(existing?.nameEn ?? '');
  const [start, setStart] = useState(existing?.start ?? '');
  const [end, setEnd] = useState(existing?.end ?? '');
  const [active, setActive] = useState(existing?.active ?? true);
  const [prices, setPrices] = useState<Record<string, PriceText>>(() => Object.fromEntries(config.sections.map((s) => {
    const p = existing?.prices.find((x) => x.sectionId === s.id);
    return [s.id, p ? { weekday: digits(p.weekday), weekend: digits(p.weekend) } : { weekday: '', weekend: '' }];
  })));
  const [errors, setErrors] = useState<{ name?: string; start?: string; end?: string; form?: string; prices: Record<string, string> }>({ prices: {} });
  const back = () => (router.canGoBack() ? router.back() : router.replace('/biz/venue'));
  // A field's error goes as soon as that field changes.
  const clearError = (k: 'name' | 'start' | 'end') => setErrors((x) => (x[k] ? { ...x, [k]: undefined } : x));
  const clearPrice = (sectionId: string) => setErrors((x) => {
    if (!x.prices[sectionId]) return x;
    const { [sectionId]: _gone, ...prices } = x.prices;
    return { ...x, prices };
  });
  // The session and the sections priced as saved so far: after a new session's first save its id is kept, so a retry
  // (its prices failed) updates that session instead of adding another, and clears a price it saved that is now empty.
  const savedId = useRef<string | null>(existing?.id ?? null);
  const priced = useRef(new Set(existing?.prices.map((p) => p.sectionId) ?? []));

  const save = useBizAction(business.id, async (v: { start: string; end: string; prices: { sectionId: string; weekday: number | null; weekend: number | null }[] }) => {
    const sessionId = await backend.biz.saveVenueSession(business.id, { id: savedId.current ?? undefined, nameAr, nameEn, start: v.start, end: v.end, active });
    savedId.current = sessionId;
    for (const p of v.prices) {
      await backend.biz.saveVenuePrices(sessionId, p.sectionId, p.weekday, p.weekend);
      if (p.weekday === null) priced.current.delete(p.sectionId);
      else priced.current.add(p.sectionId);
    }
    return sessionId;
  });

  const s = parseTime(start);
  const e = parseTime(end);
  const submit = async () => {
    const next: typeof errors = { prices: {} };
    if (!s) next.start = t('bizVenue.badTime');
    if (!e) next.end = t('bizVenue.badTime');
    const out: { sectionId: string; weekday: number | null; weekend: number | null }[] = [];
    for (const sec of config.sections) {
      const p = prices[sec.id];
      const empty = (x: string) => x.trim() === '';
      if (empty(p.weekday) && empty(p.weekend)) {
        // An empty section is sent only to stop offering it where a price was saved (before, or by an earlier try).
        if (priced.current.has(sec.id)) out.push({ sectionId: sec.id, weekday: null, weekend: null });
        continue;
      }
      if (empty(p.weekday) || empty(p.weekend)) { next.prices[sec.id] = t('bizVenue.priceBoth'); continue; }
      const wd = parsePrice(p.weekday);
      const we = parsePrice(p.weekend);
      if (wd === null || we === null || wd > VENUE_LIMITS.priceMax || we > VENUE_LIMITS.priceMax) { next.prices[sec.id] = t('bizVenue.badPrice'); continue; }
      out.push({ sectionId: sec.id, weekday: wd, weekend: we });
    }
    setErrors(next);
    if (next.start || next.end || Object.keys(next.prices).length) return;
    try {
      await save.mutateAsync({ start: s as string, end: e as string, prices: out });
      back();
    } catch (err) {
      const code = toAppError(err).code;
      setErrors({ prices: {}, ...(code === 'name_required' || code === 'too_long' ? { name: errorText(err) } : { form: errorText(err) }) });
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t(existing ? 'bizVenue.sessionEdit' : 'bizVenue.sessionNew')} />
      <Field label={t('bizVenue.nameAr')} value={nameAr} onChangeText={(v) => { clearError('name'); setNameAr(v); }} noAutocorrect maxLength={VENUE_LIMITS.nameMax} error={errors.name} />
      <Field label={t('bizVenue.nameEn')} value={nameEn} onChangeText={(v) => { clearError('name'); setNameEn(v); }} noAutocorrect maxLength={VENUE_LIMITS.nameMax} />
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1 }}><TimeField label={t('bizVenue.start')} value={start} onChangeText={(v) => { clearError('start'); setStart(v); }} error={errors.start} /></View>
        <View style={{ flex: 1 }}><TimeField label={t('bizVenue.end')} value={end} onChangeText={(v) => { clearError('end'); setEnd(v); }} error={errors.end} /></View>
      </View>
      <Txt variant="small" muted>{t('bizVenue.timeHint')}</Txt>
      {s && e && endsNextDay(s, e) ? <Txt color={colors.accent}>{t('venue.nextDay')}</Txt> : null}
      <Toggle label={t('bizVenue.active')} value={active} onChange={setActive} hint={t('bizVenue.activeHint')} />

      <Txt variant="heading" heading>{t('bizVenue.prices')}</Txt>
      <Txt variant="small" muted>{t('bizVenue.pricesHint')}</Txt>
      {config.sections.map((sec) => {
        const p = prices[sec.id];
        const set = (patch: Partial<PriceText>) => { clearPrice(sec.id); setPrices((all) => ({ ...all, [sec.id]: { ...all[sec.id], ...patch } })); };
        const label = (kind: 'weekday' | 'weekend') => t('bizVenue.priceA11y', { kind: t(`bizVenue.${kind}`), section: sectionText(sec.gender) });
        return (
          <Card key={sec.id} style={{ gap: space.sm }}>
            <Txt variant="heading">{sectionText(sec.gender)}</Txt>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <Field label={t('bizVenue.weekday')} accessibilityLabel={label('weekday')} value={p.weekday} onChangeText={(v) => set({ weekday: v })} keyboardType="decimal-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label={t('bizVenue.weekend')} accessibilityLabel={label('weekend')} value={p.weekend} onChangeText={(v) => set({ weekend: v })} keyboardType="decimal-pad" />
              </View>
            </View>
            {errors.prices[sec.id] ? <Txt variant="small" color={colors.danger}>{errors.prices[sec.id]}</Txt> : null}
          </Card>
        );
      })}
      {errors.form ? <Txt color={colors.danger}>{errors.form}</Txt> : null}
      <CheckAbove show={!!(errors.name || errors.start || errors.end) || Object.keys(errors.prices).length > 0} />
      <Button label={t('bizVenue.save')} loading={save.isPending} onPress={() => void submit()} />
    </Screen>
  );
}
