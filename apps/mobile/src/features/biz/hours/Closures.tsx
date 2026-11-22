import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { addDays, dualDate, formatTime, formatWallTime, riyadhDay } from '@/lib/dates';
import { parseTime } from '@/lib/shifts';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizOverrides, useBizStaff, useBizTimeOff } from '@/state/bizQueries';
import { useClock } from '@/state/clock';
import { Banner } from '@/theme/Banner';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { TimeField } from '@/theme/TimeField';
import { Button, Card, Chip, Field, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { countAffected } from '../calendar/attention';
import { riyadhMidnight } from '../calendar/range';
import { AffectedNotice } from '../editors/AffectedNotice';
import { DayField } from './DayField';

type Kind = 'closed' | 'off' | 'special';
const AHEAD = 60;
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+03:00`).toISOString();

/** Business closures, staff time off and special hours on a day (Eid), with the upcoming ones listed. */
export function Closures() {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const backend = useBackend();
  const clock = useClock();
  const { business } = useBiz();
  const today = riyadhDay(clock());
  const last = addDays(today, AHEAD);
  const staff = useBizStaff(business.id);
  const timeOff = useBizTimeOff(business.id, riyadhMidnight(today), riyadhMidnight(last));
  const overrides = useBizOverrides(business.id, today, last);
  const active = (staff.data ?? []).filter((m) => m.active);

  const [kind, setKind] = useState<Kind>('closed');
  const [fromDay, setFromDay] = useState(today);
  const [toDay, setToDay] = useState(today);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [who, setWho] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[] | null>(null); // null: everyone
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [affected, setAffected] = useState<number | null>(null);
  const [removing, setRemoving] = useState<{ kind: 'off' | 'special'; id: string } | null>(null);
  const saving = useRef(false);
  const add = useBizAction(business.id, async (fn: () => Promise<void>) => fn());
  const remove = useBizAction(business.id, (r: { kind: 'off' | 'special'; id: string }) =>
    (r.kind === 'off' ? backend.biz.deleteTimeOff(r.id) : backend.biz.deleteOverride(r.id)));

  if (staff.isPending) return <Loading />;
  const person = who ?? active[0]?.id ?? null;
  const team = chosen ?? active.map((m) => m.id);
  const nameOf = (id: string | null) => (staff.data ?? []).find((m) => m.id === id)?.name ?? '';
  const back = () => (router.canGoBack() ? router.back() : router.replace('/manage'));

  const submit = async () => {
    if (saving.current) return;
    setError(null);
    let fn: () => Promise<void>;
    if (kind === 'closed') {
      const end = toDay < fromDay ? fromDay : toDay;
      fn = () => backend.biz.addTimeOff(business.id, { staffId: null, startsAt: riyadhMidnight(fromDay), endsAt: riyadhMidnight(addDays(end, 1)), reason: reason.trim() });
    } else {
      const s = parseTime(startTime);
      const e = parseTime(endTime);
      if (!s || !e) { setError(t('bizHours.badTime')); return; }
      if (kind === 'off') {
        if (!person) return;
        const startsAt = at(fromDay, s);
        const endsAt = at(toDay < fromDay ? fromDay : toDay, e);
        if (Date.parse(endsAt) <= Date.parse(startsAt)) { setError(t('bizClose.endBeforeStart')); return; }
        fn = () => backend.biz.addTimeOff(business.id, { staffId: person, startsAt, endsAt, reason: reason.trim() });
      } else {
        if (s === e) { setError(t('bizHours.sameTime')); return; }
        if (!team.length) return;
        fn = async () => { for (const id of team) await backend.biz.addOverride({ staffId: id, day: fromDay, start: s, end: e }); };
      }
    }
    saving.current = true;
    try {
      await add.mutateAsync(fn);
      setReason('');
      setAffected(await countAffected(backend, business.id, clock()));
    } catch (err) {
      setError(errorText(err));
    } finally {
      saving.current = false;
    }
  };

  const doRemove = async () => {
    if (!removing) return;
    try { await remove.mutateAsync(removing); } catch (e) { setError(errorText(e)); }
    setRemoving(null);
  };

  const entries = [
    ...(timeOff.data ?? []).map((x) => ({
      key: `off-${x.id}`, sort: x.startsAt, onRemove: () => setRemoving({ kind: 'off', id: x.id }),
      title: x.staffId === null ? t('bizClose.closedAll') : t('bizClose.offFor', { name: nameOf(x.staffId) }),
      when: `${dualDate(riyadhDay(new Date(x.startsAt)), lang, hijriFirst)} ${formatTime(x.startsAt, lang)} – ${dualDate(riyadhDay(new Date(Date.parse(x.endsAt) - 1)), lang, hijriFirst)} ${formatTime(x.endsAt, lang)}`,
      reason: x.reason,
    })),
    ...(overrides.data ?? []).map((o) => ({
      key: `ov-${o.id}`, sort: at(o.day, o.start), onRemove: () => setRemoving({ kind: 'special', id: o.id }),
      title: t('bizClose.specialFor', { name: nameOf(o.staffId) }),
      when: `${dualDate(o.day, lang, hijriFirst)} ${formatWallTime(o.start, lang)} – ${formatWallTime(o.end, lang)}`,
      reason: '',
    })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  return (
    <Screen scroll>
      <Button label={t('bizCal.back')} variant="secondary" onPress={back} />
      <Banner title={t('bizClose.title')} />
      <Txt variant="heading">{t('bizClose.upcoming')}</Txt>
      {entries.length === 0 ? <Txt muted>{t('bizClose.none')}</Txt> : entries.map((x) => (
        <Card key={x.key}>
          <Txt>{x.title}</Txt>
          <Txt variant="small" muted>{x.when}</Txt>
          {x.reason ? <Txt variant="small" muted>{x.reason}</Txt> : null}
          <Button label={t('bizClose.remove')} variant="secondary" onPress={x.onRemove} />
        </Card>
      ))}

      <Txt variant="heading">{t('bizClose.kind')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {([['closed', 'closeBusiness'], ['off', 'staffOff'], ['special', 'special']] as const).map(([k, label]) => (
          <Chip key={k} label={t(`bizClose.${label}`)} selected={kind === k} onPress={() => { setError(null); setKind(k); }} />
        ))}
      </View>
      {kind === 'off' ? (
        <View style={{ gap: space.xs }}>
          <Txt variant="small" muted>{t('bizClose.who')}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {active.map((m) => <Chip key={m.id} label={m.name} selected={m.id === person} onPress={() => setWho(m.id)} />)}
          </View>
        </View>
      ) : null}
      {kind === 'special' ? (
        <View style={{ gap: space.xs }}>
          <Txt variant="small" muted>{t('bizClose.who')}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Chip label={t('bizClose.everyone')} selected={team.length === active.length} onPress={() => setChosen(null)} />
            {active.map((m) => (
              <Chip key={m.id} label={m.name} selected={team.includes(m.id) && team.length !== active.length}
                onPress={() => setChosen(chosen === null ? [m.id] : team.includes(m.id) ? team.filter((x) => x !== m.id) : [...team, m.id])} />
            ))}
          </View>
          <Txt variant="small" muted>{t('bizClose.specialHint')}</Txt>
        </View>
      ) : null}
      <DayField label={kind === 'special' ? t('bizClose.day') : t('bizClose.fromDay')} value={fromDay} onChange={(d) => { setFromDay(d); if (toDay < d) setToDay(d); }} fromDay={today} days={AHEAD} />
      {kind !== 'special' ? <DayField label={t('bizClose.toDay')} value={toDay < fromDay ? fromDay : toDay} onChange={setToDay} fromDay={fromDay} days={AHEAD} /> : null}
      {kind !== 'closed' ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}><TimeField label={t('bizClose.startTime')} value={startTime} onChangeText={setStartTime} /></View>
          <View style={{ flex: 1 }}><TimeField label={t('bizClose.endTime')} value={endTime} onChangeText={setEndTime} /></View>
        </View>
      ) : null}
      {kind !== 'special' ? <Field label={t('bizClose.reason')} value={reason} onChangeText={setReason} maxLength={200} /> : null}
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      <Button label={t('bizClose.add')} loading={add.isPending} onPress={() => void submit()} />
      <AffectedNotice count={affected} />
      <ConfirmDialog
        visible={removing !== null}
        title={t('bizClose.removeTitle')}
        confirmLabel={t('bizClose.removeConfirm')}
        cancelLabel={t('bizClose.keep')}
        destructive
        loading={remove.isPending}
        onConfirm={() => void doRemove()}
        onCancel={() => setRemoving(null)}>
        <Txt>{t('bizEd.deleteBody')}</Txt>
      </ConfirmDialog>
    </Screen>
  );
}
