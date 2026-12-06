import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import type { BizStaff, Schedule, ShiftRow, ShiftTimes } from '@/data/bizTypes';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { formatWallTime } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { parseTime, shiftsOverlap } from '@/lib/shifts';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizShifts, useBizStaff } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { Banner } from '@/theme/Banner';
import { space } from '@/theme/tokens';
import { TimeField } from '@/theme/TimeField';
import { Toggle } from '@/theme/Toggle';
import { Button, Card, ErrorState, ErrorText, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { countAffected } from '../calendar/attention';
import { AffectedNotice } from '../editors/AffectedNotice';

const DAYS = [0, 1, 2, 3, 4, 5, 6];
type Rows = Record<number, { start: string; end: string }[]>;
const empty = (): Rows => Object.fromEntries(DAYS.map((d) => [d, []]));
const rowsOf = (shifts: ShiftRow[], staffId: string, schedule: Schedule): Rows => {
  const out = empty();
  for (const s of shifts.filter((x) => x.staffId === staffId && x.schedule === schedule).sort((a, b) => a.start.localeCompare(b.start))) {
    out[s.weekday].push({ start: s.start, end: s.end });
  }
  return out;
};

export function HoursEditor() {
  const { business } = useBiz();
  const { staffId } = useLocalSearchParams<{ staffId: string }>();
  const staff = useBizStaff(business.id);
  const shifts = useBizShifts(business.id);
  if (staff.isPending || shifts.isPending) return <Loading />;
  const failed = staff.error ?? shifts.error;
  if (failed) return <ErrorState code={failed.code} onRetry={() => { void staff.refetch(); void shifts.refetch(); }} />;
  const member = staff.data!.find((m) => m.id === staffId);
  if (!member) return <ErrorState code="not_found" />;
  return <HoursForm key={member.id} member={member} staff={staff.data!} shifts={shifts.data!} />;
}

function HoursForm({ member, staff, shifts }: { member: BizStaff; staff: BizStaff[]; shifts: ShiftRow[] }) {
  const router = useRouter();
  const lang = currentLang();
  const backend = useBackend();
  const clock = useClock();
  const { business } = useBiz();
  const [schedule, setSchedule] = useState<Schedule>('regular');
  const [rows, setRows] = useState<Record<Schedule, Rows>>({ regular: rowsOf(shifts, member.id, 'regular'), ramadan: rowsOf(shifts, member.id, 'ramadan') });
  const [applyAll, setApplyAll] = useState(false);
  const [dayErrors, setDayErrors] = useState<Record<number, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [affected, setAffected] = useState<number | null>(null);
  const saving = useRef(false);
  const save = useBizAction(business.id, async (v: { ids: string[]; rows: ShiftTimes[] }) => {
    for (const id of v.ids) await backend.biz.setShifts(id, schedule, v.rows);
  });

  const current = rows[schedule];
  const setDay = (day: number, next: { start: string; end: string }[]) => {
    setMessage(null);
    setRows({ ...rows, [schedule]: { ...current, [day]: next } });
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/manage'));
  // The card names the day and the row the shift, so the fields show only «من» and «إلى»; a screen reader hears all of it.
  const label = (day: number, part: 'from' | 'to', n: number) =>
    t('bizHours.field', { day: t(`business.weekday.${day}`), part: t(`bizHours.${part}`), n: localDigits(String(n), lang) });

  const submit = async () => {
    if (saving.current) return;
    const errors: Record<number, string> = {};
    const out: ShiftTimes[] = [];
    for (const day of DAYS) {
      const parsed = current[day].map((r) => ({ weekday: day, start: parseTime(r.start), end: parseTime(r.end) }));
      if (parsed.some((r) => !r.start || !r.end)) errors[day] = t('bizHours.badTime');
      else if (parsed.some((r) => r.start === r.end)) errors[day] = t('bizHours.sameTime');
      else if (shiftsOverlap(parsed as ShiftTimes[])) errors[day] = t('errors.shift_overlap');
      else out.push(...(parsed as ShiftTimes[]));
    }
    setDayErrors(errors);
    if (Object.keys(errors).length) return;
    saving.current = true;
    setMessage(null);
    try {
      const ids = applyAll ? staff.filter((m) => m.active).map((m) => m.id) : [member.id];
      await save.mutateAsync({ ids, rows: out });
      setMessage(t('bizHours.saved'));
      setAffected(await countAffected(backend, business.id, clock()));
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      saving.current = false;
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t('bizHours.hoursOf', { name: member.name })} />
      <Segmented<Schedule>
        label={t('bizHours.title')}
        options={[{ value: 'regular', label: t('bizHours.regular') }, { value: 'ramadan', label: t('bizHours.ramadan') }]}
        value={schedule}
        onChange={(v) => { setDayErrors({}); setSchedule(v); }}
      />
      {schedule === 'ramadan' ? <Txt muted>{t('bizHours.ramadanNote')}</Txt> : null}
      {DAYS.map((day) => (
        <Card key={day}>
          <Txt variant="heading">{t(`business.weekday.${day}`)}</Txt>
          {current[day].length === 0 ? <Txt muted>{t('bizHours.closed')}</Txt> : null}
          {current[day].map((r, i) => {
            const s = parseTime(r.start);
            const e = parseTime(r.end);
            return (
              <View key={i} style={{ gap: space.xs }}>
                <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}>
                    <TimeField label={t('bizHours.from')} a11y={label(day, 'from', i + 1)} value={r.start} onChangeText={(v) => setDay(day, current[day].map((x, j) => (j === i ? { ...x, start: v } : x)))} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <TimeField label={t('bizHours.to')} a11y={label(day, 'to', i + 1)} value={r.end} onChangeText={(v) => setDay(day, current[day].map((x, j) => (j === i ? { ...x, end: v } : x)))} />
                  </View>
                </View>
                {s && e && e < s ? <Txt variant="small" muted>{t('bizHours.nextDay', { end: formatWallTime(e, lang) })}</Txt> : null}
                <Button label={t('bizHours.removeShift')} variant="secondary" onPress={() => setDay(day, current[day].filter((_, j) => j !== i))} />
              </View>
            );
          })}
          {dayErrors[day] ? <ErrorText text={dayErrors[day]} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button label={t('bizHours.addShift')} variant="secondary" onPress={() => setDay(day, [...current[day], { start: '09:00', end: '17:00' }])} />
            {current[day].length ? (
              <Button label={t('bizHours.copyAll')} variant="secondary"
                onPress={() => { setMessage(null); setRows({ ...rows, [schedule]: Object.fromEntries(DAYS.map((d) => [d, current[day].map((x) => ({ ...x }))])) }); }} />
            ) : null}
          </View>
        </Card>
      ))}
      <Toggle label={t('bizHours.applyAll')} value={applyAll} onChange={setApplyAll} />
      {message ? <Txt muted>{message}</Txt> : null}
      <Button label={t('bizEd.save')} loading={save.isPending} onPress={() => void submit()} />
      <AffectedNotice count={affected} />
    </Screen>
  );
}
