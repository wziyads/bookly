import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import type { BizBooking } from '@/data/bizTypes';
import { VENUE } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { countText } from '@/i18n/count';
import { addDays, dualDate, riyadhDay } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { bqk, useBizBookings, useBizSettings, useBizStaff } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { Banner } from '@/theme/Banner';
import { Icon } from '@/theme/Icon';
import { minTouch, radius, raised, space, useTheme } from '@/theme/tokens';
import { Chip, EmptyState, ErrorState, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { StatusBanner } from '../StatusBanner';
import { VenueCalendar } from '../venue/VenueCalendar';
import { bookingsAhead } from './attention';
import { BizBookingCard } from './BizBookingCard';
import { dayChipLabel } from './dayLabel';
import { income } from './income';
import { daysRange } from './range';

const PAST_DAYS = 7;

/**
 * The calendar tab: a venue's bookings for a venue (0041), else the day and week of appointments. The business list says
 * which, so neither waits on the settings (offline they may never come); only when the list could not say do the settings
 * decide, with an error and a retry when they fail rather than a guess.
 */
export function Calendar() {
  const { business } = useBiz();
  const settings = useBizSettings(business.id);
  const category = business.categorySlug ?? settings.data?.categorySlug ?? null;
  if (category === VENUE) return <VenueCalendar />;
  if (category !== null) return <ServiceCalendar />;
  if (settings.isLoadingError) return <Screen><ErrorState code={settings.error.code} onRetry={() => void settings.refetch()} /></Screen>;
  return <Loading />;
}

function ServiceCalendar() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const { business, isOwner } = useBiz();
  const now = useClock()();
  const today = riyadhDay(now);
  const settings = useBizSettings(business.id);
  const staff = useBizStaff(business.id);
  const [view, setView] = useState<'day' | 'week'>('day');
  const [day, setDay] = useState(today);
  const [showPast, setShowPast] = useState(false);
  const [filter, setFilter] = useState<string | null>(null);
  // Editors link here with ?attention=1 after a change leaves bookings uncovered; a tap on the chip takes over.
  const params = useLocalSearchParams<{ attention?: string }>();
  const [attentionChoice, setAttention] = useState<boolean | null>(null);
  const attention = attentionChoice ?? params.attention === '1';

  const staffId = isOwner ? filter : business.staffId;
  const backend = useBackend();
  const ahead = Math.min(settings.data?.maxDaysAhead ?? 60, 365);
  const opts = staffId ? { staffId } : {};
  const dayList = useBizBookings(business.id, attention ? null : daysRange(day, view === 'day' ? 1 : 7), opts);
  // "Needs attention" looks across the whole booking window, in pieces the server accepts.
  const flaggedList = useQuery({
    queryKey: bqk.attention(business.id, today, ahead, opts),
    queryFn: () => bookingsAhead(backend, business.id, now, ahead, opts),
    enabled: attention && settings.isSuccess,
  });
  const list = attention ? flaggedList : dayList;
  // Today first, so it is always in view; the past week is one tap away (corrections are allowed for 7 days).
  const days = showPast
    ? Array.from({ length: PAST_DAYS + 1 }, (_, i) => addDays(today, i - PAST_DAYS))
    : Array.from({ length: ahead + 1 }, (_, i) => addDays(today, i));
  const money = (n: number) => formatSar(n, lang);
  const count = (n: number) => localDigits(String(n), lang);

  const chipLabel = (d: string) => dayChipLabel(d, now);
  const open = (b: BizBooking) =>
    router.push({ pathname: '/biz/booking/[id]', params: { id: b.id, day: riyadhDay(new Date(b.start)) } });
  const cards = (rows: BizBooking[]) => rows.map((b) => (
    <BizBookingCard key={b.id} booking={b} showStaff={isOwner && !filter} onPress={() => open(b)} />
  ));

  const body = () => {
    if (list.isPending) return <Loading />;
    if (list.isLoadingError) return <ErrorState code={toAppError(list.error).code} onRetry={() => void list.refetch()} />;
    const rows = list.data;
    if (attention) {
      const flagged = rows.filter((b) => b.conflict);
      if (!flagged.length) return <EmptyState title={t('bizCal.attentionEmpty')} />;
      const byDay = [...new Set(flagged.map((b) => riyadhDay(new Date(b.start))))];
      return byDay.map((d) => (
        <View key={d} style={{ gap: space.sm }}>
          <Txt variant="small" muted>{dualDate(d, lang, hijriFirst)}</Txt>
          {cards(flagged.filter((b) => riyadhDay(new Date(b.start)) === d))}
        </View>
      ));
    }
    if (view === 'day') {
      const todays = rows.filter((b) => riyadhDay(new Date(b.start)) === day);
      const sum = income(todays);
      return (
        <>
          <Txt variant="small" muted>{dualDate(day, lang, hijriFirst)}</Txt>
          {todays.length ? cards(todays) : <EmptyState title={t('bizCal.empty')} />}
          {isOwner ? <Txt muted>{t('bizCal.completedToday', { count: count(sum.completed), total: money(sum.total) })}</Txt> : null}
        </>
      );
    }
    const week = Array.from({ length: 7 }, (_, i) => addDays(day, i));
    const total = income(rows);
    return (
      <>
        {week.map((d) => {
          const these = rows.filter((b) => riyadhDay(new Date(b.start)) === d);
          const sum = income(these);
          return (
            <Pressable
              key={d}
              testID={`week-${d}`}
              accessibilityRole="button"
              onPress={() => { setDay(d); setView('day'); }}
              style={{ padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface, ...raised(colors) }}>
              <Txt>{dualDate(d, lang, hijriFirst)}</Txt>
              <Txt muted>{countText('bizCal.bookings', these.length)}</Txt>
              {isOwner ? <Txt variant="small" muted>{t('bizCal.completedToday', { count: count(sum.completed), total: money(sum.total) })}</Txt> : null}
            </Pressable>
          );
        })}
        {isOwner ? <Txt muted>{t('bizCal.weekTotal', { count: count(total.completed), total: money(total.total) })}</Txt> : null}
      </>
    );
  };

  return (
    <Screen scroll>
      <Banner title={t('biz.tabs.calendar')} subtitle={localName(business.nameAr, business.nameEn, lang)}>
        {business.status === 'approved' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('bizCal.walkIn')}
            onPress={() => router.push('/biz/walk-in')}
            style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: space.sm,
              paddingVertical: space.xs, paddingHorizontal: space.lg, borderRadius: radius.lg, backgroundColor: colors.gold, opacity: pressed ? 0.85 : 1 })}>
            <Icon name="add" color={colors.onGold} />
            <Txt color={colors.onGold} style={{ fontFamily: 'IBMPlexSansArabic_600SemiBold' }}>{t('bizCal.walkIn')}</Txt>
          </Pressable>
        ) : null}
      </Banner>
      <StatusBanner status={business.status} note={business.statusNote} businessId={business.id} isOwner={isOwner} />
      <Segmented<'day' | 'week'>
        label={t('biz.tabs.calendar')}
        options={[{ value: 'day', label: t('bizCal.day') }, { value: 'week', label: t('bizCal.week') }]}
        value={view}
        onChange={(v) => { setAttention(false); setView(v); }}
      />
      {!attention ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          <Chip label={showPast ? t('bizCal.later') : t('bizCal.earlier')} selected={false} onPress={() => { setShowPast(!showPast); setDay(today); }} />
          {days.map((d) => <View key={d} testID={`day-${d}`}><Chip label={chipLabel(d)} selected={d === day} onPress={() => setDay(d)} /></View>)}
        </ScrollView>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {isOwner ? (
          <>
            <Chip label={t('bizCal.all')} selected={filter === null} onPress={() => setFilter(null)} />
            {(staff.data ?? []).filter((s) => s.active).map((s) => (
              <Chip key={s.id} label={s.name} selected={filter === s.id} onPress={() => setFilter(s.id)} />
            ))}
          </>
        ) : null}
        <Chip label={t('bizCal.attention')} selected={attention} onPress={() => setAttention(!attention)} />
      </View>
      {attention ? <Txt variant="small" muted>{t('bizCal.attentionHint')}</Txt> : null}
      {body()}
    </Screen>
  );
}
