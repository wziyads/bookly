import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import type { VenueConfig } from '@/data/bizTypes';
import { VENUE_LIMITS, type VenueOverride } from '@/data/venue';
import { DateInput } from '@/features/pets/records/DateInput';
import { dayFrom, partsOf, type DateParts } from '@/features/pets/records/recordText';
import { sectionText } from '@/features/venue/venueText';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { localName } from '@/lib/names';
import { useFormErrors } from '@/lib/useFormErrors';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useVenueConfig } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { Button, CheckAbove, ErrorState, Field, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { countAffected } from '../calendar/attention';
import { AffectedNotice } from '../editors/AffectedNotice';
import { parsePrice } from '../editors/numbers';
import { RadioList } from './parts';

const ALL = 'all';

/** Route /biz/venue-override/[id] ('new' adds one): a price or closed for dates, one session or all, one section or all, a label. */
export function VenueOverrideEditor() {
  const { business } = useBiz();
  const { id } = useLocalSearchParams<{ id: string }>();
  const config = useVenueConfig(business.id);
  if (config.isPending) return <Loading />;
  if (config.isError) return <ErrorState code={config.error.code} onRetry={() => void config.refetch()} />;
  const existing = id === 'new' ? null : config.data.overrides.find((o) => o.id === id) ?? null;
  if (id !== 'new' && !existing) return <ErrorState code="not_found" />;
  return <OverrideForm key={existing?.id ?? 'new'} config={config.data} existing={existing} />;
}

function OverrideForm({ config, existing }: { config: VenueConfig; existing: VenueOverride | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const { business } = useBiz();
  const clock = useClock();
  const [affected, setAffected] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const saving = useRef(false);
  const [from, setFrom] = useState<DateParts>(partsOf(existing?.startsOn ?? null, lang));
  const [to, setTo] = useState<DateParts>(partsOf(existing?.endsOn ?? null, lang));
  const [session, setSession] = useState<string>(existing?.sessionId ?? ALL);
  const [section, setSection] = useState<string>(existing?.sectionId ?? ALL);
  const [closed, setClosed] = useState(existing?.closed ?? false);
  const [price, setPrice] = useState(existing?.price !== null && existing?.price !== undefined ? localDigits(String(existing.price), lang) : '');
  const [label, setLabel] = useState(existing?.label ?? '');
  const { errors, setErrors, clear, edit, anyFieldError } = useFormErrors<'dates' | 'price' | 'form'>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Once only: a count that ends after the owner pressed Back must not pop the screen beneath as well.
  const gone = useRef(false);
  const back = () => {
    if (gone.current) return;
    gone.current = true;
    if (router.canGoBack()) router.back();
    else router.replace('/biz/venue');
  };

  const save = useBizAction(business.id, (input: Parameters<typeof backend.biz.saveVenueOverride>[1]) => backend.biz.saveVenueOverride(business.id, input));
  const remove = useBizAction(business.id, (id: string) => backend.biz.deleteVenueOverride(id));

  // The closure is saved whatever the count does: a count that fails goes back as if it found none, never as a save error.
  const countLeft = async () => {
    setCounting(true);
    try {
      return await countAffected(backend, business.id, clock());
    } catch {
      return 0;
    } finally {
      setCounting(false);
    }
  };

  const submit = async () => {
    if (saving.current || counting) return;
    const a = dayFrom(from);
    const b = dayFrom(to);
    const next: typeof errors = {};
    if (typeof a !== 'string' || a === 'bad' || a === 'hijri' || typeof b !== 'string' || b === 'bad' || b === 'hijri' || b < a) next.dates = t('bizVenue.badDates');
    const amount = closed ? null : parsePrice(price);
    if (!closed && (amount === null || amount > VENUE_LIMITS.priceMax)) next.price = t('bizVenue.badPrice');
    setErrors(next);
    if (next.dates || next.price) return;
    saving.current = true;
    try {
      await save.mutateAsync({
        id: existing?.id, startsOn: a as string, endsOn: b as string, sessionId: session === ALL ? null : session, sectionId: section === ALL ? null : section,
        closed, price: amount, label,
      });
      // A closure can leave visits uncovered: count them afresh and stay to say so; a price never does.
      const left = closed ? await countLeft() : 0;
      if (left > 0) setAffected(left);
      else back();
    } catch (e) {
      setErrors({ form: errorText(e) });
    } finally {
      saving.current = false;
    }
  };
  const doDelete = async () => {
    if (!existing) return;
    try {
      await remove.mutateAsync(existing.id);
      setConfirmDelete(false);
      back();
    } catch (e) {
      setConfirmDelete(false);
      setErrors({ form: errorText(e) });
    }
  };

  // From Save until the editor goes back or shows the notice the form is read-only: «تم» then leaves exactly what was saved.
  const locked = save.isPending || counting || affected !== null;

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t(existing ? 'bizVenue.overrideEdit' : 'bizVenue.overrideNew')} />
      <View testID="override-from"><DateInput label={t('bizVenue.from')} value={from} onChange={edit(setFrom, 'dates')} disabled={locked} /></View>
      <View testID="override-to"><DateInput label={t('bizVenue.to')} value={to} onChange={edit(setTo, 'dates')} error={errors.dates} disabled={locked} /></View>
      <RadioList label={t('bizVenue.scopeSession')} value={session} onChange={setSession} disabled={locked}
        options={[{ value: ALL, label: t('bizVenue.allSessions') }, ...config.sessions.map((s) => ({ value: s.id, label: localName(s.nameAr, s.nameEn, lang) }))]} />
      <RadioList label={t('bizVenue.scopeSection')} value={section} onChange={setSection} disabled={locked}
        options={[{ value: ALL, label: t('bizVenue.allSections') }, ...config.sections.map((s) => ({ value: s.id, label: sectionText(s.gender) }))]} />
      <Txt variant="small" muted>{t('bizVenue.specificWins')}</Txt>
      <Segmented<'price' | 'closed'> label={t('bizVenue.kind')} value={closed ? 'closed' : 'price'} onChange={(v) => { clear('price'); setClosed(v === 'closed'); }}
        disabled={locked} options={[{ value: 'price', label: t('bizVenue.kindPrice') }, { value: 'closed', label: t('bizVenue.kindClosed') }]} />
      {closed ? null : <Field label={t('bizVenue.price')} value={price} onChangeText={edit(setPrice, 'price')} keyboardType="decimal-pad" error={errors.price} editable={!locked} />}
      <Field label={t('bizVenue.label')} value={label} onChangeText={setLabel} noAutocorrect placeholder={t('bizVenue.labelPlaceholder')} maxLength={VENUE_LIMITS.labelMax}
        editable={!locked} />
      {errors.form ? <Txt color={colors.danger}>{errors.form}</Txt> : null}
      <AffectedNotice count={affected} />
      <CheckAbove show={anyFieldError} />
      {affected ? <Button label={t('search.done')} onPress={back} />
        : <Button label={t('bizVenue.save')} loading={save.isPending || counting} onPress={() => void submit()} />}
      {existing && !affected ? <Button label={t('bizVenue.delete')} variant="danger" disabled={remove.isPending || locked} onPress={() => setConfirmDelete(true)} /> : null}
      <ConfirmDialog visible={confirmDelete} destructive title={t('bizVenue.deleteTitle')} confirmLabel={t('bizVenue.deleteConfirm')} cancelLabel={t('bizVenue.keep')}
        loading={remove.isPending} onConfirm={() => void doDelete()} onCancel={() => setConfirmDelete(false)}>
        <Txt>{t('bizVenue.deleteBody')}</Txt>
      </ConfirmDialog>
      <View style={{ height: space.lg }} />
    </Screen>
  );
}
