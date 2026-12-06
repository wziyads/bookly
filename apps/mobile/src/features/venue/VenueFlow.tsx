import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { isVenue, type BusinessDetail, type VenueBooking, type VenueDetails, type VenueType } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { addDays, riyadhDay } from '@/lib/dates';
import { AppError, type AppErrorCode } from '@/lib/errors';
import { localName } from '@/lib/names';
import { useClock } from '@/state/clock';
import { clearVenueDraft, useVenueDraft, type VenueDraft } from '@/state/draft';
import { useBusiness, useVenue, useVenueAvailability } from '@/state/queries';
import { space } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Screen } from '@/theme/ui';

import { Notice, StepHeader } from '@/features/booking/parts';

import { capacityOf, chosenRows, firstIncomplete, parseGuests, venueInput, venueSteps, venueTotal, type VenueStep } from './flowRules';
import { VenueDatePicker } from './VenueDatePicker';
import { AddonsStep, GuestsStep, guestsProblem, SectionsStep, SessionStep, TermsStep } from './VenueSteps';
import { bookedSummary, VenueConfirm, VenueDone, type VenueSummaryData } from './VenueSummary';
import { placeVars } from './venueText';
import { useSubmitVenue } from './useSubmitVenue';

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
const NOTICE_CODES: readonly AppErrorCode[] = ['section_busy', 'price_changed', 'terms_changed', 'closed', 'unavailable'];
/** Why the customer was sent back, in words for that step (naming the place by its type). */
const noticeText = (code: AppErrorCode, type: VenueType | null | undefined) =>
  (NOTICE_CODES.includes(code) ? t(`venue.notice.${code}`, placeVars(type)) : errorText(new AppError(code)));

function Unavailable() {
  return (
    <Screen>
      <EmptyState title={t('business.notFoundTitle')} hint={t('business.notFoundHint')} />
      <Button label={t('booking.backHome')} onPress={() => router.replace('/')} />
    </Screen>
  );
}

function Flow({ business, venue, openOnSummary }: { business: BusinessDetail; venue: VenueDetails; openOnSummary: boolean }) {
  const lang = currentLang();
  const [draft, update] = useVenueDraft(business.id);
  const today = riyadhDay(useClock()());
  const [notice, setNotice] = useState<{ step: VenueStep; code: AppErrorCode } | null>(null);
  const [done, setDone] = useState<{ data: VenueSummaryData; earlier: boolean } | null>(null);

  // A saved date that can no longer be booked (the draft outlived it) is dropped with the session.
  const stale = draft.day !== null && (draft.day <= today || draft.day > addDays(today, business.maxDaysAhead));
  useEffect(() => {
    if (stale) update({ day: null, sessionId: null, sectionIds: [] });
  }, [stale, update]);
  const current: VenueDraft = stale ? { ...draft, day: null, sessionId: null, sectionIds: [] } : draft;

  const avail = useVenueAvailability(business.id, current.day);
  const rows = avail.data;
  // What the loaded day no longer offers is dropped: a section taken meanwhile, a session with nothing free.
  const gone = rows !== undefined && current.sessionId !== null
    && (!rows.some((r) => r.sessionId === current.sessionId && r.free)
      || current.sectionIds.some((id) => !rows.some((r) => r.sessionId === current.sessionId && r.sectionId === id && r.free)));
  useEffect(() => {
    if (!gone || !rows) return;
    const open = rows.filter((r) => r.sessionId === current.sessionId && r.free).map((r) => r.sectionId);
    update(open.length ? { sectionIds: current.sectionIds.filter((id) => open.includes(id)) } : { sessionId: null, sectionIds: [] });
  }, [gone, rows, current.sessionId, current.sectionIds, update]);
  // The add-ons and the terms as the venue has them now.
  const addonIds = current.addonIds.filter((id) => venue.addons.some((a) => a.id === id));

  const steps = venueSteps(venue);
  const reach = firstIncomplete(current, venue, rows);
  const [step, setStep] = useState<VenueStep>(() => (openOnSummary ? reach : 'date'));
  const capped = steps.indexOf(step) > steps.indexOf(reach);
  if (capped) setStep(reach);
  const view: VenueStep = capped ? reach : step;

  const price = rows ? venueTotal(rows, venue, { ...current, addonIds }) : null;
  const input = venueInput(business.id, { ...current, addonIds }, price?.total ?? null);
  const session = rows?.find((r) => r.sessionId === current.sessionId);
  const summary: VenueSummaryData | null = price && session && input ? {
    business, day: input.day, sessionName: localName(session.sessionNameAr, session.sessionNameEn, lang), startTime: session.startTime,
    start: session.start, endTime: session.endTime, sections: chosenRows(rows ?? [], current).map((r) => r.sectionGender).sort((a) => (a === 'male' ? -1 : 1)),
    guests: input.guests, lines: price.lines, total: price.total, termsVersion: venue.terms && input.termsId ? venue.terms.version : null,
  } : null;

  // What was booked: a booking found after a lost answer as it exists (never the draft, which may hold another date);
  // otherwise what was sent, this render's draft.
  const onDone = (earlier: boolean, found?: VenueBooking) => {
    const data = found ? bookedSummary(business, found, lang) : summary;
    if (data) setDone({ data, earlier });
    clearVenueDraft(business.id);
  };
  // Back to the step the refusal is about, without what it refused (the data is read again by the submit hook).
  const onProblem = (to: VenueStep, code: AppErrorCode) => {
    if (to === 'session') update({ sessionId: null, sectionIds: [] });
    if (to === 'date') update({ day: null, sessionId: null, sectionIds: [] });
    if (to === 'terms') update({ termsId: null });
    setNotice({ step: to, code });
    setStep(to);
  };
  const booking = useSubmitVenue({ businessId: business.id, input, onDone, onProblem });

  const go = (next: VenueStep) => {
    booking.clearError();
    setNotice(null);
    setStep(next);
  };
  const next = () => go(steps[steps.indexOf(view) + 1]);
  const back = () => {
    const i = steps.indexOf(view);
    if (i === 0) leave();
    else go(steps[i - 1]);
  };
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  if (done) {
    return (
      <Screen key="done" scroll>
        <VenueDone data={done.data} earlier={done.earlier} />
      </Screen>
    );
  }

  const shownNotice = notice?.step === view && view !== 'summary' ? <Notice tone="info" text={noticeText(notice.code, business.venueType)} /> : null;
  const needRows = (render: (r: NonNullable<typeof rows>) => ReactNode) => {
    if (avail.isPending) return <Loading />;
    if (avail.isLoadingError) return <ErrorState code={avail.error.code} onRetry={() => void avail.refetch()} />;
    return render(avail.data);
  };
  const guests = parseGuests(current.guests);

  const body = () => {
    switch (view) {
      case 'date':
        return (
          <>
            <VenueDatePicker maxDaysAhead={business.maxDaysAhead} day={current.day}
              onDay={(day) => day !== current.day && update({ day, sessionId: null, sectionIds: [] })} />
            <Button label={t('booking.continue')} onPress={next} disabled={!current.day} />
          </>
        );
      case 'session':
        return needRows((r) => (
          <>
            <SessionStep rows={r} sessionId={current.sessionId} venueType={business.venueType}
              onSession={(id) => id !== current.sessionId && update({ sessionId: id, sectionIds: [] })} />
            <Button label={t('booking.continue')} onPress={next}
              disabled={!r.some((x) => x.sessionId === current.sessionId && x.free)} />
          </>
        ));
      case 'sections':
        return needRows((r) => (
          <>
            <SectionsStep rows={r} sessionId={current.sessionId as string} sectionIds={current.sectionIds}
              onToggle={(id) => update({ sectionIds: toggle(current.sectionIds, id) })} />
            <Button label={t('booking.continue')} onPress={next} disabled={current.sectionIds.length === 0} />
          </>
        ));
      case 'guests':
        return needRows((r) => (
          <>
            <GuestsStep rows={r} draft={current} onGuests={(v) => update({ guests: v })} />
            <Button label={t('booking.continue')} onPress={next}
              disabled={guests === null || guestsProblem(r, current) !== null || guests > capacityOf(r, current)} />
          </>
        ));
      case 'addons':
        return (
          <>
            <AddonsStep venue={venue} addonIds={addonIds} guests={guests ?? 0} onToggle={(id) => update({ addonIds: toggle(addonIds, id) })} />
            <Button label={t('booking.continue')} onPress={next} />
          </>
        );
      case 'terms':
        return venue.terms ? (
          <>
            <TermsStep terms={venue.terms} venueType={business.venueType} accepted={current.termsId === venue.terms.id}
              onAccept={(v) => update({ termsId: v ? venue.terms?.id ?? null : null })} />
            <Button label={t('booking.continue')} onPress={next} disabled={current.termsId !== venue.terms.id} />
          </>
        ) : null;
      case 'summary':
        return needRows(() => (summary ? (
          <VenueConfirm data={summary} notes={current.notes} onNotes={(notes) => update({ notes })} loading={booking.loading} error={booking.error}
            notice={notice?.step === 'summary' ? noticeText(notice.code, business.venueType) : null} onConfirm={() => void booking.submit()} />
        ) : <Loading />));
    }
  };

  // A new key per step: each opens at the top, not at the offset the last one was left at.
  return (
    <Screen key={`step-${view}`} scroll>
      <StepHeader title={t(`venue.steps.${view}`, placeVars(business.venueType))} n={steps.indexOf(view) + 1} total={steps.length} onBack={back} />
      <View style={{ gap: space.lg }}>
        {shownNotice}
        {body()}
      </View>
    </Screen>
  );
}

function Loader({ businessId, openOnSummary }: { businessId: string; openOnSummary: boolean }) {
  const business = useBusiness(businessId);
  const venue = useVenue(businessId, business.data !== undefined && isVenue(business.data));
  if (business.isPending) return <Loading />;
  if (business.isLoadingError) {
    if (business.error.code === 'not_found') return <Unavailable />;
    return <ErrorState code={business.error.code} onRetry={() => void business.refetch()} />;
  }
  if (!isVenue(business.data)) return <Unavailable />;
  if (venue.isPending) return <Loading />;
  if (venue.isLoadingError) return <ErrorState code={venue.error.code} onRetry={() => void venue.refetch()} />;
  return <Flow business={business.data} venue={venue.data} openOnSummary={openOnSummary} />;
}

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? '';

/** Route /venue/[businessId]?step=summary: date, session, sections, guests, add-ons, terms, summary, then done. */
export function VenueFlow() {
  const params = useLocalSearchParams<{ businessId?: string; step?: string }>();
  const businessId = one(params.businessId);
  if (!businessId) return <Unavailable />;
  return <Loader businessId={businessId} openOnSummary={one(params.step) === 'summary'} />;
}
