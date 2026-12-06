import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { AdminStatus, ReviewedDetails } from '@/data/adminTypes';
import { ADMIN_LIMITS, isResubmitted, reviewedDetails } from '@/data/adminTypes';
import { currentLang, t } from '@/i18n';
import { joinList } from '@/lib/separator';
import { countText } from '@/i18n/count';
import { errorText } from '@/i18n/errorText';
import { dualDate, riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { localName } from '@/lib/names';
import { aqk, useAdminAction, useAdminBusinesses, useAdminBusinessReports } from '@/state/adminQueries';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useCategories, useCities } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { useTheme } from '@/theme/tokens';
import { Button, Card, ErrorState, ErrorText, Field, Loading, Screen, Txt } from '@/theme/ui';

import { reportsLine } from './reportsLine';

function Fact({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <Txt variant="small" muted>{label}</Txt>
      <Txt style={ltr ? { writingDirection: 'ltr' } : undefined}>{value}</Txt>
    </View>
  );
}

/** One business, everything an admin needs to decide, and the decisions its status allows. */
export function AdminBusinessDetail() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const list = useAdminBusinesses();
  const categories = useCategories().data;
  const cities = useCities().data;
  // An approval sends the details it was of; a rejection or suspension is about the business, so it sends none.
  const decide = useAdminAction((v: { status: AdminStatus; note?: string; seen?: ReviewedDetails }) => (v.seen
    ? backend.admin.setBusinessStatus(String(id), v.status, v.note, v.seen)
    : backend.admin.setBusinessStatus(String(id), v.status, v.note)));
  // 0068: the open reports of this business, and keeping it as it is.
  const reports = useAdminBusinessReports().data?.find((r) => r.businessId === id);
  const keep = useAdminAction(() => backend.admin.keepBusiness(String(id)));
  const [dialog, setDialog] = useState<'rejected' | 'suspended' | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/admin'));

  if (list.isPending) return <Loading />;
  if (list.isLoadingError) return <ErrorState code={list.error.code} onRetry={() => void list.refetch()} />;
  const b = list.data.find((x) => x.id === id);
  if (!b) return <Screen><Txt color={colors.danger}>{t('admin.notFound')}</Txt><Button label={t('admin.back')} variant="secondary" onPress={back} /></Screen>;

  const category = categories?.find((c) => c.slug === b.categorySlug);
  const city = cities?.find((c) => c.id === b.cityId);
  const resubmitted = isResubmitted(b);
  const n = (v: number) => localDigits(String(v), lang);
  // Booking-worded codes read wrong here; say what happened to the business.
  const message = (e: unknown) => {
    const code = toAppError(e).code;
    return code === 'invalid_transition' ? t('admin.staleStatus') : code === 'not_found' ? t('admin.notFound')
      : code === 'details_changed' ? t('admin.detailsChanged') : errorText(e);
  };

  const approve = async () => {
    setError(null);
    try {
      await decide.mutateAsync({ status: 'approved', seen: reviewedDetails(b) });
    } catch (e) {
      setError(message(e));
      // Show what the owner changed, to decide on that: here and in the home tabs (as a decision's success refreshes them).
      if (toAppError(e).code === 'details_changed') void qc.invalidateQueries({ queryKey: aqk.all });
    }
  };
  const keepAsIs = async () => {
    setError(null);
    try {
      await keep.mutateAsync(undefined);
    } catch (e) {
      setError(message(e));
    }
  };
  const open = (kind: 'rejected' | 'suspended') => {
    setNote('');
    setError(null);
    setDialog(kind);
    void list.refetch(); // a fresh count of upcoming bookings before a suspension
  };
  const confirm = async () => {
    if (!dialog) return;
    if (!note.trim()) { setError(t('errors.note_required')); return; }
    setError(null);
    try {
      await decide.mutateAsync({ status: dialog, note: note.trim() });
      setDialog(null);
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <Screen scroll>
      <Button label={t('admin.back')} variant="secondary" onPress={back} />
      <Banner title={localName(b.nameAr, b.nameEn, lang)} subtitle={t(`admin.tabs.${b.status}`)} />
      <Card>
        {/* The Arabic name is what an approval pins; the banner shows the English one in English. */}
        {lang === 'en' && b.nameEn.trim() ? <Fact label={t('admin.nameAr')} value={b.nameAr} /> : null}
        {b.ownerName ? <Fact label={t('admin.owner')} value={b.ownerName} /> : null}
        {b.ownerPhone ? <Fact label={t('admin.ownerPhone')} value={b.ownerPhone} ltr /> : null}
        {b.phone ? <Fact label={t('admin.businessPhone')} value={b.phone} ltr /> : null}
        <Fact label={t('admin.cr')} value={b.crNumber} ltr />
        {b.vetLicence ? <Fact label={t('admin.vetLicence')} value={b.vetLicence} ltr /> : null}
        {b.venueType ? <Fact label={t('admin.venueType')} value={t(`venue.type.${b.venueType}`)} /> : null}
        <Fact label={t('admin.servesLabel')} value={t(`serves.${b.serves}`)} />
        {/* The district in both languages: the Arabic one is in the line below, the English one (when given) here. */}
        {b.districtEn.trim() ? <Fact label={t('bizSet.districtEn')} value={b.districtEn} /> : null}
        <Txt muted>
          {joinList([category && localName(category.nameAr, category.nameEn, lang), city && localName(city.nameAr, city.nameEn, lang), b.district || null]
            .filter((x): x is string => Boolean(x)), lang)}
        </Txt>
        <Txt>{joinList([countText('admin.servicesN', b.services), countText('admin.staffN', b.staff), countText('admin.photosN', b.photos)], lang)}</Txt>
        <Txt>{t('admin.upcoming', { count: n(b.upcoming) })}</Txt>
        <Txt variant="small" muted>{t('admin.registered', { date: dualDate(riyadhDay(new Date(b.createdAt)), lang, hijriFirst) })}</Txt>
        {resubmitted ? <Txt variant="small" color={colors.accent}>{t('admin.resubmitted')}</Txt> : null}
        {b.statusNote ? <Fact label={t(resubmitted ? 'admin.earlierReason' : 'admin.noteLabel')} value={b.statusNote} /> : null}
      </Card>

      {reports ? (
        <Card>
          <Txt color={colors.accent}>{reportsLine(reports, lang)}</Txt>
          <Button label={t('businessReport.keep')} variant="secondary" loading={keep.isPending} onPress={() => void keepAsIs()} />
        </Card>
      ) : null}
      {/* The screen shows only how many photos there are: an approved business is also seen as customers see it. */}
      {b.status === 'approved' && backend.capabilities.businessReports ? (
        <Button label={t('businessReport.openPage')} variant="secondary" onPress={() => router.push(`/business/${b.id}`)} />
      ) : null}
      {b.status === 'pending' || b.status === 'rejected' ? (
        <Button label={t('admin.approve')} loading={decide.isPending && dialog === null} onPress={() => void approve()} />
      ) : null}
      {b.status === 'suspended' ? (
        <Button label={t('admin.reinstate')} loading={decide.isPending && dialog === null} onPress={() => void approve()} />
      ) : null}
      {b.status === 'approved' ? <Button label={t('admin.suspend')} variant="secondary" onPress={() => open('suspended')} /> : null}
      {b.status === 'pending' || b.status === 'suspended' ? (
        <Button label={t('admin.reject')} variant="secondary" onPress={() => open('rejected')} />
      ) : null}
      {error && dialog === null ? <ErrorText text={error} /> : null}

      <ConfirmDialog
        visible={dialog !== null}
        title={dialog === 'suspended' ? t('admin.suspendTitle') : t('admin.rejectTitle')}
        confirmLabel={dialog === 'suspended' ? t('admin.suspendConfirm') : t('admin.rejectConfirm')}
        cancelLabel={t('admin.keep')}
        destructive
        loading={decide.isPending}
        onConfirm={() => void confirm()}
        onCancel={() => { setDialog(null); setError(null); }}>
        <Txt muted>{t('admin.reasonHint')}</Txt>
        {dialog === 'suspended' && b.upcoming > 0 ? <Txt>{countText('admin.suspendBookings', b.upcoming)}</Txt> : null}
        <Field label={t('admin.reason')} value={note} onChangeText={setNote} maxLength={ADMIN_LIMITS.noteMax} multiline
          submitBehavior="blurAndSubmit" returnKeyType="done" />
        {error ? <ErrorText text={error} /> : null}
      </ConfirmDialog>
    </Screen>
  );
}
