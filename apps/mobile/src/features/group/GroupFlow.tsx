import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import type { BusinessDetail } from '@/data/types';
import { t } from '@/i18n';
import { dayChips } from '@/lib/dates';
import type { AppErrorCode } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { clearGroupDraft, hasGroupDraft, useGroupDraft, type GroupDraft } from '@/state/draft';
import { useBusiness } from '@/state/queries';
import { Button, EmptyState, ErrorState, Loading, Screen } from '@/theme/ui';

import { StepHeader } from '@/features/booking/parts';

import { ArrangementStep } from './ArrangementStep';
import { GroupConfirm, GroupDone } from './GroupConfirm';
import type { GroupSummaryData } from './GroupSummary';
import { GroupTimeStep } from './GroupTimeStep';
import { PeopleStep } from './PeopleStep';
import { firstIncomplete, GROUP_STEPS, groupQuery, noErrors, peopleErrors, servicesFor, type GroupStep, type Me } from './rules';
import { useSubmitGroup } from './useSubmitGroup';

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

function Unavailable({ title, hint }: { title: string; hint: string }) {
  return (
    <Screen>
      <EmptyState title={title} hint={hint} />
      <Button label={t('booking.backHome')} onPress={() => router.replace('/')} />
    </Screen>
  );
}

function Flow({ business, openOnConfirm }: { business: BusinessDetail; openOnConfirm: boolean }) {
  const { status, profile } = useAuth();
  const [draft, update] = useGroupDraft(business.id);
  const now = useClock()();
  const [notice, setNotice] = useState<{ step: GroupStep; code: AppErrorCode } | null>(null);
  const [forced, setForced] = useState(false);
  const [done, setDone] = useState<{ summary: GroupSummaryData; earlier: boolean } | null>(null);

  // A saved day that is no longer offered (the draft outlived the day) is dropped with its time.
  const chips = dayChips(now, business.maxDaysAhead);
  const stale = draft.day !== null && (draft.day < chips[0] || draft.day > chips[chips.length - 1]);
  useEffect(() => {
    if (stale) update({ day: null, start: null });
  }, [stale, update]);
  const me: Me | null = status === 'ready' && profile ? { name: profile.fullName, gender: profile.gender } : null;
  // A man at a women's salon books for others: until something is chosen, nobody in the group is "me".
  const forOthers = !hasGroupDraft(business.id) && me !== null && servicesFor(business, me.gender, true).length === 0;
  const current: GroupDraft = stale ? { ...draft, day: null, start: null }
    : forOthers ? { ...draft, people: draft.people.map((p) => ({ ...p, self: false })) } : draft;
  const errors = peopleErrors(current, business, me);
  const reach = firstIncomplete(current, noErrors(errors));
  const [step, setStep] = useState<GroupStep>(() => (openOnConfirm ? reach : 'people'));
  // Never a step the draft cannot support: back to the first one still missing something (after sign-in, the
  // profile may make "me" a problem, which the people step then shows at once).
  const capped = GROUP_STEPS.indexOf(step) > GROUP_STEPS.indexOf(reach);
  if (capped) {
    setStep(reach);
    if (reach === 'people') setForced(true);
  }
  const view: GroupStep = capped ? reach : step;

  const meLabel = profile?.fullName ? t('booking.meName', { name: profile.fullName }) : t('booking.meOnly');
  const summaryAt = (start: string): GroupSummaryData => ({
    business, start, arrangement: current.arrangement,
    people: current.people.flatMap((p) => {
      const service = business.services.find((s) => s.id === p.serviceId);
      return service ? [{ key: p.key, label: p.self ? meLabel : p.name.trim(), service }] : [];
    }),
  });

  // The summary of what was sent: this render's draft.
  const onDone = (start: string, earlier: boolean) => {
    setDone({ summary: summaryAt(start), earlier });
    clearGroupDraft(business.id);
  };
  const onTimeProblem = (code: AppErrorCode) => {
    update({ start: null });
    setNotice({ step: 'time', code });
    setStep('time');
  };
  const onPeopleProblem = (code: AppErrorCode) => {
    setNotice({ step: 'people', code });
    setStep('people');
  };
  const booking = useSubmitGroup({ business, draft: current, me, onDone, onPeopleProblem, onTimeProblem });
  const onStale = () => {
    update({ start: null });
    setNotice({ step: 'time', code: 'staff_busy' });
  };

  const go = (next: GroupStep) => {
    booking.clearError();
    setNotice(null);
    setStep(next);
  };
  const back = () => {
    const i = GROUP_STEPS.indexOf(view);
    if (i === 0) leave();
    else go(GROUP_STEPS[i - 1]);
  };
  // Who comes and how they follow each other decide which times fit: a change drops the chosen time.
  const changeGroup = (patch: Partial<GroupDraft>) => {
    update({ ...patch, start: null });
    setNotice(null);
  };

  if (done) {
    return (
      <Screen key="done" scroll>
        <GroupDone summary={done.summary} earlier={done.earlier} />
      </Screen>
    );
  }

  // A new key per step: each opens at the top, not at the offset the last one was left at.
  return (
    <Screen key={`step-${view}`} scroll>
      <StepHeader title={t(`group.steps.${view}`)} n={GROUP_STEPS.indexOf(view) + 1} total={GROUP_STEPS.length} onBack={back} />
      {view === 'people' ? (
        <PeopleStep
          business={business}
          draft={current}
          update={changeGroup}
          me={me}
          errors={errors}
          forced={forced}
          notice={notice?.step === 'people' ? notice.code : null}
          onContinue={() => { setForced(false); go('arrangement'); }}
        />
      ) : view === 'arrangement' ? (
        <ArrangementStep
          value={current.arrangement}
          onChange={(arrangement) => arrangement !== current.arrangement && changeGroup({ arrangement })}
          onContinue={() => go('time')}
        />
      ) : view === 'time' ? (
        <GroupTimeStep
          business={business}
          query={groupQuery(business, current, me)}
          day={current.day}
          start={current.start}
          notice={notice?.step === 'time' ? notice.code : null}
          onDay={(day) => day !== current.day && update({ day, start: null })}
          onStart={(start) => { update({ start }); setNotice(null); }}
          onStale={onStale}
          onContinue={() => go('confirm')}
        />
      ) : current.start ? (
        <GroupConfirm
          summary={summaryAt(current.start)}
          notes={current.notes}
          onNotes={(notes) => update({ notes })}
          loading={booking.loading}
          error={booking.error}
          onConfirm={() => void booking.submit()}
        />
      ) : null}
    </Screen>
  );
}

function Loader({ businessId, openOnConfirm }: { businessId: string; openOnConfirm: boolean }) {
  const query = useBusiness(businessId);
  if (query.isPending) return <Loading />;
  if (query.isLoadingError) {
    if (query.error.code === 'not_found') return <Unavailable title={t('business.notFoundTitle')} hint={t('business.notFoundHint')} />;
    return <ErrorState code={query.error.code} onRetry={() => void query.refetch()} />;
  }
  if (!query.data.groupBookings) return <Unavailable title={t('group.unavailableTitle')} hint={t('group.unavailableHint')} />;
  return <Flow business={query.data} openOnConfirm={openOnConfirm} />;
}

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? '';

/** Route /group/[businessId]?step=confirm: people, arrangement, time, confirm, then done. */
export function GroupFlow() {
  const params = useLocalSearchParams<{ businessId?: string; step?: string }>();
  const businessId = one(params.businessId);
  if (!businessId) return <Unavailable title={t('business.notFoundTitle')} hint={t('business.notFoundHint')} />;
  return <Loader businessId={businessId} openOnConfirm={one(params.step) === 'confirm'} />;
}
