import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import type { BizBooking } from '@/data/bizTypes';
import { currentLang, t } from '@/i18n';
import { addDays, dualDate, relativeDayKey, riyadhDay, riyadhWeekday } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { formatSar } from '@/lib/money';
import { useAuth } from '@/state/AuthProvider';
import { useBizBookings, useBizSettings, useBizStaff } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { radius, space, useTheme } from '@/theme/tokens';
import { Button, Chip, EmptyState, ErrorState, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { StatusBanner } from '../StatusBanner';
import { BizBookingCard } from './BizBookingCard';
import { income } from './income';
import { daysRange } from './range';

const PAST_DAYS = 7;
const ATTENTION_DAYS = 31; // the server's largest range

export function Calendar() {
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
  const [filter, setFilter] = useState<string | null>(null);
  // Editors link here with ?attention=1 after a change leaves bookings uncovered; a tap on the chip takes over.
  const params = useLocalSearchParams<{ attention?: string }>();
  const [attentionChoice, setAttention] = useState<boolean | null>(null);
  const attention = attentionChoice ?? params.attention === '1';

  const staffId = isOwner ? filter : business.staffId;
  const range = attention ? daysRange(today, ATTENTION_DAYS) : daysRange(day, view === 'day' ? 1 : 7);
  const list = useBizBookings(business.id, range, staffId ? { staffId } : {});
  const ahead = Math.min(settings.data?.maxDaysAhead ?? 30, 60);
  const days = Array.from({ length: PAST_DAYS + ahead + 1 }, (_, i) => addDays(today, i - PAST_DAYS));
  const money = (n: number) => formatSar(n, lang);
  const count = (n: number) => localDigits(String(n), lang);

  const chipLabel = (d: string) => {
    const rel = relativeDayKey(d, now);
    if (rel) return t(`booking.${rel}`);
    const weekday = t(`business.weekday.${riyadhWeekday(new Date(`${d}T12:00:00Z`))}`);
    return t('booking.dayChip', { weekday, day: localDigits(String(Number(d.slice(8))), lang) });
  };
  const open = (b: BizBooking) =>
    router.push({ pathname: '/biz/booking/[id]', params: { id: b.id, day: riyadhDay(new Date(b.start)) } });
  const cards = (rows: BizBooking[]) => rows.map((b) => (
    <BizBookingCard key={b.id} booking={b} showStaff={isOwner && !filter} onPress={() => open(b)} />
  ));

  const body = () => {
    if (list.isPending) return <Loading />;
    if (list.isError) return <ErrorState code={list.error.code} onRetry={() => void list.refetch()} />;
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
              style={{ padding: space.md, gap: space.xs, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
              <Txt>{dualDate(d, lang, hijriFirst)}</Txt>
              <Txt muted>{t('bizCal.bookingsCount', { count: count(these.length) })}</Txt>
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
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <Txt variant="title" heading>{t('biz.tabs.calendar')}</Txt>
        {business.status === 'approved' ? (
          <Button label={t('bizCal.walkIn')} onPress={() => router.push('/biz/walk-in')} />
        ) : null}
      </View>
      <StatusBanner status={business.status} />
      <Segmented<'day' | 'week'>
        label={t('biz.tabs.calendar')}
        options={[{ value: 'day', label: t('bizCal.day') }, { value: 'week', label: t('bizCal.week') }]}
        value={view}
        onChange={(v) => { setAttention(false); setView(v); }}
      />
      {!attention ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {days.map((d) => <Chip key={d} label={chipLabel(d)} selected={d === day} onPress={() => setDay(d)} />)}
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
