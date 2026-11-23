import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import type { BusinessDetail, Service } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { dayChips } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import type { AppErrorCode } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { clearDraft, getDraft, useDraft } from '@/state/draft';
import { qk, useBusiness } from '@/state/queries';
import { Icon } from '@/theme/Icon';
import { minTouch, space, useTheme } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Screen, Txt } from '@/theme/ui';

import { ConfirmStep } from './ConfirmStep';
import { Done } from './Done';
import { PersonStep } from './PersonStep';
import { firstIncomplete, isPlaceProblem, offersHome, sectionProblem, stepsFor, type Step } from './rules';
import { StaffStep } from './StaffStep';
import type { SummaryData } from './Summary';
import { TimeStep } from './TimeStep';
import { useSubmitBooking, type OnDone } from './useSubmitBooking';
import { WhereStep } from './WhereStep';

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

function Unavailable() {
  return (
    <Screen>
      <EmptyState title={t('booking.unavailableTitle')} hint={t('booking.unavailableHint')} />
      <Button label={t('booking.backHome')} onPress={() => router.replace('/')} />
    </Screen>
  );
}

function Header({ step, steps, onBack }: { step: Step; steps: Step[]; onBack: () => void }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const n = steps.indexOf(step) + 1;
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('booking.back')}
          onPress={onBack}
          hitSlop={space.sm}
          style={{ minHeight: minTouch, minWidth: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Icon name="chevron-back" color={colors.primary} />
          <Txt color={colors.primary}>{t('booking.back')}</Txt>
        </Pressable>
        <Txt variant="small" muted>
          {t('booking.progress', { n: localDigits(String(n), lang), total: localDigits(String(steps.length), lang) })}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: space.xs }}>
        {steps.map((s, i) => (
          <View key={s} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i < n - 1 ? colors.primary : i === n - 1 ? colors.gold : colors.border }} />
        ))}
      </View>
      <Txt variant="title" heading>{t(`booking.steps.${step}`)}</Txt>
    </View>
  );
}

function Flow({ business, service, openOnConfirm }: { business: BusinessDetail; service: Service; openOnConfirm: boolean }) {
  const { status, profile } = useAuth();
  const qc = useQueryClient();
  const [draft, update] = useDraft(service.id);
  // "Where" is asked only when a home visit is on offer; otherwise every booking is at the business.
  const homeOffered = offersHome(business, service);
  const steps = stepsFor(homeOffered);
  const [step, setStep] = useState<Step>(() => (openOnConfirm ? firstIncomplete(draft, homeOffered) : 'who'));
  const [notice, setNotice] = useState<AppErrorCode | null>(null);
  const [done, setDone] = useState<{ id: string; summary: SummaryData; earlier: boolean } | null>(null);
  const now = useClock()();

  // A saved day that is no longer offered (the draft outlived the day) is dropped with its slot.
  const chips = dayChips(now, business.maxDaysAhead);
  const first = chips[0];
  const last = chips[chips.length - 1];
  const stale = draft.day !== null && (draft.day < first || draft.day > last);
  useEffect(() => {
    if (stale) update({ day: null, slot: null });
  }, [stale, update]);
  const current: typeof draft = stale ? { ...draft, day: null, slot: null } : draft;
  const atHome = homeOffered && current.where === 'home';

  // The person served decides the section: the profile for "me" (once known), the chosen gender for a guest.
  const profileGender = status === 'ready' ? profile?.gender ?? null : null;
  const personGender = draft.who === 'guest' ? draft.guest.gender : profileGender;
  // Until a signed-out customer's gender is known, browse the service's own section; checked after sign-in.
  const slotGender = personGender ?? service.gender;
  // Never a step the draft cannot support (for example Confirm after the slot was cleared elsewhere), nor
  // "where" once the business stopped offering home visits.
  const reach = firstIncomplete(current, homeOffered);
  const capped = !steps.includes(step) || steps.indexOf(step) > steps.indexOf(reach);
  // Keep the stored step in line, so finishing the capped step still needs Continue.
  if (capped) setStep(reach);
  const view: Step = sectionProblem(personGender, service) ? 'who' : capped ? reach : step;

  const staffName = draft.staffId === 'any' ? null : business.staff.find((p) => p.id === draft.staffId)?.name ?? null;
  const meLabel = profile?.fullName ? t('booking.meName', { name: profile.fullName }) : t('booking.meOnly');
  const person = draft.who === 'guest' ? draft.guest.name.trim() : meLabel;
  const summary: SummaryData | null = current.slot
    ? {
      business, service, slot: current.slot, person, staff: staffName ?? t('booking.anyStaff'),
      home: atHome ? { address: current.home.address.trim(), fee: business.homeFee } : null,
    }
    : null;

  const onDone: OnDone = (id, doneSummary, earlier) => {
    setDone({ id, summary: doneSummary, earlier });
    clearDraft(service.id);
  };
  const onSlotGone = (code: AppErrorCode) => {
    update({ slot: null });
    setNotice(code);
    setStep('time');
  };
  // A refused place goes back to "where". When home visits are no longer possible at all, the time is chosen again
  // (the slots differ) and the business is reloaded, which may take the "where" step away.
  const onPlaceProblem = (code: AppErrorCode) => {
    if (code === 'home_unavailable' || code === 'no_location') {
      update({ slot: null });
      void qc.invalidateQueries({ queryKey: qk.business(business.id) });
    }
    setNotice(code);
    setStep('where');
  };
  const booking = useSubmitBooking({ business, service, draft: current, atHome, summary, meLabel, onDone, onSlotGone, onPlaceProblem });

  const go = (next: Step) => {
    booking.clearError();
    setStep(next);
  };
  const back = () => {
    const i = steps.indexOf(view);
    if (i === 0) leave();
    else go(steps[i - 1]);
  };

  if (done) {
    return (
      <Screen scroll>
        <Done bookingId={done.id} summary={done.summary} earlier={done.earlier} />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Header step={view} steps={steps} onBack={back} />
      {view === 'who' ? (
        <PersonStep
          draft={draft}
          update={(patch) => { update(patch); setStep('who'); }}
          service={service}
          personGender={personGender}
          onContinue={() => go('staff')}
        />
      ) : view === 'staff' ? (
        <StaffStep
          business={business}
          service={service}
          personGender={personGender}
          staffId={draft.staffId}
          onChange={(staffId) => staffId !== draft.staffId && update({ staffId, slot: null })}
          onContinue={() => go(homeOffered ? 'where' : 'time')}
        />
      ) : view === 'where' ? (
        <WhereStep
          business={business}
          where={draft.where}
          home={draft.home}
          notice={notice && isPlaceProblem(notice) ? notice : null}
          onWhere={(where) => {
            if (where === draft.where) return;
            update({ where, slot: null });
            setNotice(null);
          }}
          onAddress={(address) => update({ home: { ...draft.home, address } })}
          // Read the stored draft: the address may have changed while the device was finding the location.
          onLocation={(lat, lng) => {
            update({ home: { ...getDraft(service.id).home, lat, lng } });
            setNotice(null);
          }}
          onContinue={() => { setNotice(null); go('time'); }}
        />
      ) : view === 'time' ? (
        <TimeStep
          business={business}
          service={service}
          gender={slotGender}
          staffId={draft.staffId}
          atHome={atHome}
          day={current.day}
          slot={current.slot}
          notice={notice}
          onDay={(day) => day !== draft.day && update({ day, slot: null })}
          onSlot={(slot) => { update({ slot }); setNotice(null); }}
          onSlotStale={() => { update({ slot: null }); setNotice('staff_busy'); }}
          onContinue={() => go('confirm')}
        />
      ) : summary ? (
        <ConfirmStep
          summary={summary}
          notes={draft.notes}
          onNotes={(notes) => update({ notes })}
          loading={booking.loading}
          error={booking.error}
          onConfirm={() => void booking.submit()}
        />
      ) : null}
    </Screen>
  );
}

function Loader({ serviceId, businessId, openOnConfirm }: { serviceId: string; businessId: string; openOnConfirm: boolean }) {
  const query = useBusiness(businessId);
  if (query.isPending) return <Loading />;
  if (query.isError) {
    if (query.error.code === 'not_found') return <Unavailable />;
    return <ErrorState code={query.error.code} onRetry={() => void query.refetch()} />;
  }
  const service = query.data.services.find((s) => s.id === serviceId);
  if (!service) return <Unavailable />;
  return <Flow business={query.data} service={service} openOnConfirm={openOnConfirm} />;
}

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? '';

/** Route /book/[serviceId]?businessId=…&step=confirm: who, staff, time, confirm, then done. */
export function BookingFlow() {
  const params = useLocalSearchParams<{ serviceId?: string; businessId?: string; step?: string }>();
  const serviceId = one(params.serviceId);
  const businessId = one(params.businessId);
  if (!serviceId || !businessId) return <Unavailable />;
  return <Loader serviceId={serviceId} businessId={businessId} openOnConfirm={one(params.step) === 'confirm'} />;
}
