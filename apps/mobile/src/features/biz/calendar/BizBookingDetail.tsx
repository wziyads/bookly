import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { BizStatus } from '@/data/bizTypes';
import { currentLang, t } from '@/i18n';
import { countText } from '@/i18n/count';
import { errorText } from '@/i18n/errorText';
import { dualDate, formatTime, riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { mapsUrl } from '@/lib/maps';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { ageText, sexText, sizeText, speciesText } from '@/features/pets/petText';
import { useOpenLink } from '@/lib/useOpenLink';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizBookings } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, EmptyState, ErrorState, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { leaveText } from './BizBookingCard';
import { Badge, BizStatusBadge } from './BizStatusBadge';
import { ClinicRecords } from './ClinicRecords';
import { daysRange } from './range';

const CORRECTION_MS = 7 * 86_400_000;

function Row({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <Txt variant="small" muted>{label}</Txt>
      <Txt style={ltr ? { writingDirection: 'ltr' } : undefined}>{value}</Txt>
    </View>
  );
}

export function BizBookingDetail() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const backend = useBackend();
  const { business, isOwner } = useBiz();
  const now = useClock()().getTime();
  const { id, day: dayParam } = useLocalSearchParams<{ id: string; day?: string }>();
  const day = typeof dayParam === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : riyadhDay(new Date(now));
  const list = useBizBookings(business.id, daysRange(day, 1), { includeCancelled: true, ...(isOwner ? {} : { staffId: business.staffId ?? undefined }) });
  const action = useBizAction(business.id, (status: BizStatus) => backend.biz.setStatus(id, status));
  const { open, failed } = useOpenLink();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/calendar'));
  const backButton = <Button label={t('bizCal.back')} variant="secondary" onPress={back} />;

  if (list.isPending) return <Loading />;
  if (list.isError) return <Screen>{backButton}<ErrorState code={list.error.code} onRetry={() => void list.refetch()} /></Screen>;
  const b = list.data.find((x) => x.id === id);
  if (!b) return <Screen>{backButton}<EmptyState title={t('bizCal.notFound')} /></Screen>;

  const started = now >= Date.parse(b.start);
  // An app booking that has ended is completed or a no-show, never cancelled (the server refuses it: too_late); a walk-in
  // entered by mistake can still be removed (no customer is told of it).
  const ended = b.source === 'app' && now >= Date.parse(b.end);
  const today = riyadhDay(new Date(now));
  const leave = leaveText(b, lang);
  const correctable = (b.status === 'completed' || b.status === 'no_show') && now <= Date.parse(b.start) + CORRECTION_MS;
  // A pet's visit may be recorded once it happened: completed, or confirmed from its day on (as save_clinic_record).
  const bookingDay = riyadhDay(new Date(b.start));
  const visited = b.status === 'completed' || (b.status === 'confirmed' && bookingDay <= today);

  const run = async (status: BizStatus) => {
    setError(null);
    try {
      await action.mutateAsync(status);
      if (status === 'cancelled_by_business') {
        setConfirmCancel(false);
        back();
      }
    } catch (e) {
      setConfirmCancel(false);
      const tooLate = toAppError(e).code === 'too_late';
      setError(tooLate ? t(status === 'cancelled_by_business' ? 'bizCal.cancelTooLate' : 'bizCal.correctionTooLate') : errorText(e));
    }
  };

  return (
    <Screen scroll>
      {backButton}
      <Banner title={t('bizCal.detailTitle')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        <BizStatusBadge status={b.status} />
        {b.source === 'walk_in' ? <Badge icon="person" label={t('bizCal.walkInBadge')} color={colors.muted} /> : null}
        {b.atHome ? <Badge icon="home" label={t('bizCal.homeVisit')} color={colors.primary} /> : null}
        {b.groupId ? <Badge icon="people" label={t('bizCal.group', { n: localDigits(String(b.groupSize ?? 0), lang) })} color={colors.accent} /> : null}
        {b.conflict ? <Badge icon="alert" label={t('bizCal.attention')} color={colors.danger} /> : null}
        {b.lateCancel && b.status === 'cancelled_by_customer' ? <Badge icon="alert" label={t('bizCal.lateCancel')} color={colors.accent} /> : null}
      </View>
      <Card>
        {/* A venue's site visit (0043): named in Bookly's words, and free. */}
        <Txt variant="heading">{b.siteVisit ? t('visit.title') : localName(b.serviceNameAr, b.serviceNameEn, lang)}</Txt>
        <Txt>{dualDate(riyadhDay(new Date(b.start)), lang, hijriFirst)}</Txt>
        <Txt>{t('booking.timeRange', { start: formatTime(b.start, lang), end: formatTime(b.end, lang) })}</Txt>
        {leave ? <Txt color={colors.primary}>{leave}</Txt> : null}
        {b.petId ? (
          // A pet's booking: its name and, for the owner and the booking's staff, its basics; the number is its owner's.
          <>
            <Row label={t('bizCal.pet')} value={b.personName || b.personFirstName} />
            {b.pet ? <Row label={t('bizCal.petKind')} value={speciesText(b.pet.species)} /> : null}
            {b.pet?.breed ? <Row label={t('bizCal.petBreed')} value={b.pet.breed} /> : null}
            {b.pet?.size ? <Row label={t('bizCal.petSize')} value={sizeText(b.pet.size)} /> : null}
            {b.pet && ageText(b.pet.birthDate, today) ? <Row label={t('bizCal.petAge')} value={ageText(b.pet.birthDate, today) as string} /> : null}
            {b.pet?.sex ? <Row label={t('bizCal.petSex')} value={sexText(b.pet.sex)} /> : null}
            {b.personPhone ? <Row label={t('bizCal.petOwnerPhone')} value={b.personPhone} ltr /> : null}
          </>
        ) : (
          <>
            {b.personName || b.personFirstName ? <Row label={t('bizCal.person')} value={b.personName || b.personFirstName} /> : null}
            {b.personPhone ? <Row label={t('bizCal.phone')} value={b.personPhone} ltr /> : null}
          </>
        )}
        <Row label={t('bizCal.staff')} value={b.staffName} />
        <Row label={t('bizCal.price')} value={b.siteVisit ? t('visit.free') : formatSar(b.price, lang)} />
        {b.atHome ? <Row label={t('bizCal.travelFee')} value={formatSar(b.travelFee, lang)} /> : null}
        {b.atHome ? <Row label={t('bizCal.total')} value={formatSar(b.price + b.travelFee, lang)} /> : null}
        {b.atHome && b.homeAddress ? <Row label={t('bizCal.address')} value={b.homeAddress} /> : null}
        {b.notes ? <Row label={t('bizCal.notes')} value={b.notes} /> : null}
      </Card>
      {b.personPhone ? <Button label={t('bizCal.call')} variant="secondary" onPress={() => open(`tel:${b.personPhone}`)} /> : null}
      {/* The location is only sent to the owner and the booking's staff member. */}
      {b.atHome && b.homeLat !== null && b.homeLng !== null ? (
        <Button
          label={t('bizCal.openMap')}
          variant="secondary"
          onPress={() => open(mapsUrl(b.homeLat as number, b.homeLng as number, t('bizCal.homeVisit')))}
        />
      ) : null}
      {failed ? <Txt color={colors.danger}>{t('errors.unknown')}</Txt> : null}
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      {b.status === 'confirmed' && started ? (
        <>
          <Button label={t('bizCal.markCompleted')} loading={action.isPending} onPress={() => void run('completed')} />
          <Button label={t('bizCal.markNoShow')} variant="secondary" disabled={action.isPending} onPress={() => void run('no_show')} />
        </>
      ) : null}
      {correctable ? (
        <Button
          label={b.status === 'completed' ? t('bizCal.toNoShow') : t('bizCal.toCompleted')}
          variant="secondary"
          loading={action.isPending}
          onPress={() => void run(b.status === 'completed' ? 'no_show' : 'completed')}
        />
      ) : null}
      {b.petId ? (
        <ClinicRecords businessId={business.id} petId={b.petId} canAdd={visited} beforeVisit={b.status === 'confirmed' && bookingDay > today} />
      ) : null}
      {b.status === 'confirmed' && !ended ? (
        <Button label={t('bizCal.cancel')} variant="danger" disabled={action.isPending} onPress={() => setConfirmCancel(true)} />
      ) : null}
      <ConfirmDialog
        visible={confirmCancel}
        title={t('bizCal.cancelTitle')}
        confirmLabel={t('bizCal.cancelConfirm')}
        cancelLabel={t('bizCal.cancelKeep')}
        destructive
        loading={action.isPending}
        onConfirm={() => void run('cancelled_by_business')}
        onCancel={() => setConfirmCancel(false)}>
        {/* A group is one booking: the owner cancels every person still to come; a staff member only their own people. */}
        <Txt>{b.groupId ? t(isOwner ? 'bizCal.cancelGroupBody' : 'bizCal.cancelGroupStaffBody', { people: countText('group.people', b.groupSize ?? 0) }) : t('bizCal.cancelBody')}</Txt>
      </ConfirmDialog>
    </Screen>
  );
}
