import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { isResubmitted, type AdminBusiness, type AdminBusinessReport } from '@/data/adminTypes';
import type { BusinessStatus } from '@/data/bizTypes';
import { currentLang, t } from '@/i18n';
import { listText } from '@/i18n/listText';
import { joinList } from '@/lib/separator';
import { dualDate, riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { localName } from '@/lib/names';
import { useAdminBusinesses, useAdminBusinessReports } from '@/state/adminQueries';
import { useBackend } from '@/state/BackendProvider';
import { useAuth } from '@/state/AuthProvider';
import { useCategories, useCities } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { radius, raised, space, useTheme } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { reportsLine } from './reportsLine';

const TABS: BusinessStatus[] = ['pending', 'approved', 'suspended', 'rejected'];
/** The closed tab exists only where owners can close a business (0066). */
const TABS_WITH_CLOSED: BusinessStatus[] = [...TABS, 'closed'];

function BusinessCard({ b }: { b: AdminBusiness }) {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const category = useCategories().data?.find((c) => c.slug === b.categorySlug);
  const city = useCities().data?.find((c) => c.id === b.cityId);
  const name = localName(b.nameAr, b.nameEn, lang);
  const where = joinList([category && localName(category.nameAr, category.nameEn, lang), city && localName(city.nameAr, city.nameEn, lang)]
    .filter((x): x is string => Boolean(x)), lang);
  const resubmitted = isResubmitted(b);
  const registered = t('admin.registered', { date: dualDate(riyadhDay(new Date(b.createdAt)), lang, hijriFirst) });
  const licence = b.vetLicence ? t('admin.licenceLine', { licence: b.vetLicence }) : null;
  const venueType = b.venueType ? t('admin.venueTypeLine', { type: t(`venue.type.${b.venueType}`) }) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={listText([name, where, venueType, b.ownerName, licence, registered, resubmitted ? t('admin.resubmitted') : null, b.statusNote ? (resubmitted ? t('admin.earlierNote', { note: b.statusNote }) : b.statusNote) : null])}
      onPress={() => router.push(`/admin/business/${b.id}`)}
      style={({ pressed }) => ({ padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1, ...raised(colors) })}>
      <Txt variant="heading">{name}</Txt>
      {where ? <Txt variant="small" muted>{where}</Txt> : null}
      {venueType ? <Txt variant="small" muted>{venueType}</Txt> : null}
      {b.ownerName ? <Txt variant="small">{b.ownerName}</Txt> : null}
      {licence ? <Txt variant="small" muted>{licence}</Txt> : null}
      <Txt variant="small" muted>{registered}</Txt>
      {resubmitted ? <Txt variant="small" color={colors.accent}>{t('admin.resubmitted')}</Txt> : null}
      {b.statusNote ? <Txt variant="small" color={colors.accent}>{resubmitted ? t('admin.earlierNote', { note: b.statusNote }) : b.statusNote}</Txt> : null}
    </Pressable>
  );
}

/** A reported business: its name, how many reports and why; it opens the business. */
function ReportedRow({ r }: { r: AdminBusinessReport }) {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const name = localName(r.nameAr, r.nameEn, lang);
  const line = reportsLine(r, lang);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={listText([name, line])}
      onPress={() => router.push(`/admin/business/${r.businessId}`)}
      style={({ pressed }) => ({ padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1, ...raised(colors) })}>
      <Txt variant="heading">{name}</Txt>
      <Txt variant="small" color={colors.accent}>{line}</Txt>
    </Pressable>
  );
}

/** The admin panel's first screen: businesses by status (waiting first) and the reference data. */
export function AdminHome() {
  const router = useRouter();
  const lang = currentLang();
  const tabs = useBackend().capabilities.closeBusiness ? TABS_WITH_CLOSED : TABS;
  const [status, setStatus] = useState<BusinessStatus>('pending');
  const list = useAdminBusinesses(status);
  const waiting = useAdminBusinesses('pending').data?.length ?? 0;
  // Only while the gate is on (the query is not asked otherwise); a failure here leaves the rest of the screen as it is.
  const reported = useAdminBusinessReports().data ?? [];

  const body = () => {
    if (list.isPending) return <Loading />;
    if (list.isLoadingError) return <ErrorState code={list.error.code} onRetry={() => void list.refetch()} />;
    if (list.data.length === 0) return <EmptyState title={t('admin.empty')} />;
    return <View style={{ gap: space.md }}>{list.data.map((b) => <BusinessCard key={b.id} b={b} />)}</View>;
  };

  return (
    <Screen scroll>
      <Button label={t('admin.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} />
      <Banner title={t('admin.title')} subtitle={waiting > 0 ? t('admin.waiting', { count: localDigits(String(waiting), lang) }) : undefined} />
      {reported.length > 0 ? (
        <View style={{ gap: space.md }}>
          <Txt variant="heading" heading>{t('businessReport.adminHeading')}</Txt>
          {reported.map((r) => <ReportedRow key={r.businessId} r={r} />)}
        </View>
      ) : null}
      <Segmented<BusinessStatus>
        label={t('admin.title')}
        fit={tabs.length > 4}
        options={tabs.map((s) => ({ value: s, label: t(`admin.tabs.${s}`) }))}
        value={status}
        onChange={setStatus}
      />
      {body()}
      <Txt variant="heading" heading>{t('admin.reference')}</Txt>
      <Button label={t('admin.calendar')} variant="secondary" onPress={() => router.push('/admin/calendar')} />
      <Button label={t('admin.cities')} variant="secondary" onPress={() => router.push('/admin/cities')} />
      <Button label={t('admin.categories')} variant="secondary" onPress={() => router.push('/admin/categories')} />
      <Button label={t('reviews.title')} variant="secondary" onPress={() => router.push('/admin/reviews')} />
    </Screen>
  );
}
