import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { BusinessDetail, Service } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import type { AppErrorCode } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { clearDraft, useDraft } from '@/state/draft';
import { useBusiness } from '@/state/queries';
import { Icon } from '@/theme/Icon';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Screen, Txt } from '@/theme/ui';

import { ConfirmStep } from './ConfirmStep';
import { Done } from './Done';
import { PersonStep } from './PersonStep';
import { firstIncomplete, sectionProblem, STEPS, type Step } from './rules';
import { StaffStep } from './StaffStep';
import type { SummaryData } from './Summary';
import { TimeStep } from './TimeStep';
import { useSubmitBooking } from './useSubmitBooking';

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

function Unavailable() {
  return (
    <Screen>
      <EmptyState title={t('booking.unavailableTitle')} hint={t('booking.unavailableHint')} />
      <Button label={t('booking.backHome')} onPress={() => router.replace('/')} />
    </Screen>
  );
}

function Header({ step, onBack }: { step: Step; onBack: () => void }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const n = STEPS.indexOf(step) + 1;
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
          {t('booking.progress', { n: localDigits(String(n), lang), total: localDigits(String(STEPS.length), lang) })}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: space.xs }}>
        {STEPS.map((s, i) => (
          <View key={s} style={{ flex: 1, height: 4, borderRadius: radius.sm, backgroundColor: i < n ? colors.primary : colors.border }} />
        ))}
      </View>
      <Txt variant="title" heading>{t(`booking.steps.${step}`)}</Txt>
    </View>
  );
}

function Flow({ business, service, openOnConfirm }: { business: BusinessDetail; service: Service; openOnConfirm: boolean }) {
  const { status, profile } = useAuth();
  const [draft, update] = useDraft(service.id);
  const [step, setStep] = useState<Step>(() => (openOnConfirm ? firstIncomplete(draft) : 'who'));
  const [notice, setNotice] = useState<AppErrorCode | null>(null);
  const [done, setDone] = useState<{ id: string; summary: SummaryData } | null>(null);

  // The person served decides the section: the profile for "me" (once known), the chosen gender for a guest.
  const profileGender = status === 'ready' ? profile?.gender ?? null : null;
  const personGender = draft.who === 'guest' ? draft.guest.gender : profileGender;
  // Until a signed-out customer's gender is known, browse the service's own section; checked after sign-in.
  const slotGender = personGender ?? service.gender;
  const view: Step = sectionProblem(personGender, service) ? 'who' : step;

  const staffName = draft.staffId === 'any' ? null : business.staff.find((p) => p.id === draft.staffId)?.name ?? null;
  const person = draft.who === 'guest'
    ? draft.guest.name.trim()
    : profile?.fullName ? t('booking.meName', { name: profile.fullName }) : t('booking.meOnly');
  const summary: SummaryData | null = draft.slot
    ? { business, service, slot: draft.slot, person, staff: staffName ?? t('booking.anyStaff') }
    : null;

  const onDone = (id: string) => {
    if (summary) setDone({ id, summary });
    clearDraft(service.id);
  };
  const onSlotGone = (code: AppErrorCode) => {
    update({ slot: null });
    setNotice(code);
    setStep('time');
  };
  const booking = useSubmitBooking({ business, service, draft, onDone, onSlotGone });

  const go = (next: Step) => {
    booking.clearError();
    setStep(next);
  };
  const back = () => {
    const i = STEPS.indexOf(view);
    if (i === 0) leave();
    else go(STEPS[i - 1]);
  };

  if (done) {
    return (
      <Screen scroll>
        <Done bookingId={done.id} summary={done.summary} />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Header step={view} onBack={back} />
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
          staffId={draft.staffId}
          onChange={(staffId) => staffId !== draft.staffId && update({ staffId, slot: null })}
          onContinue={() => go('time')}
        />
      ) : view === 'time' ? (
        <TimeStep
          business={business}
          service={service}
          gender={slotGender}
          staffId={draft.staffId}
          day={draft.day}
          slot={draft.slot}
          notice={notice}
          onDay={(day) => day !== draft.day && update({ day, slot: null })}
          onSlot={(slot) => { update({ slot }); setNotice(null); }}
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
