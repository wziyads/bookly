import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { AdminPeriod } from '@/data/adminTypes';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { addDays, dualDate } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { useAdminAction, useAdminPeriods } from '@/state/adminQueries';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { Banner } from '@/theme/Banner';
import { minTouch, radius, space, useTheme } from '@/theme/tokens';
import { Button, Card, EmptyState, ErrorState, ErrorText, Loading, Screen, Txt } from '@/theme/ui';

const MAX_MOVE = 3; // the database refuses bigger corrections

function Step({ label, text, onPress, disabled }: { label: string; text: string; onPress: () => void; disabled: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: minTouch, paddingVertical: space.xs, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: disabled ? colors.border : colors.primary,
        alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      <Txt variant="small" color={disabled ? colors.muted : colors.primary}>{text}</Txt>
    </Pressable>
  );
}

function PeriodCard({ p }: { p: AdminPeriod }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const [delta, setDelta] = useState({ s: 0, e: 0 });
  const [error, setError] = useState<string | null>(null);
  const save = useAdminAction((v: { s: string; e: string }) => backend.admin.setPeriod(p.id, v.s, v.e));
  const startsOn = addDays(p.startsOn, delta.s);
  const endsOn = addDays(p.endsOn, delta.e);
  const kind = t(`admin.cal.kinds.${p.kind}`);
  const year = localDigits(String(p.hijriYear), lang);
  const label = (edge: 'start' | 'end', dir: 'earlier' | 'later') =>
    t('admin.cal.move', { edge: t(`admin.cal.${edge}`), kind, year, dir: t(`admin.cal.${dir}`) });
  const nudge = (edge: 's' | 'e', by: number) => { setError(null); setDelta((d) => ({ ...d, [edge]: d[edge] + by })); };

  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync({ s: startsOn, e: endsOn });
      setDelta({ s: 0, e: 0 });
    } catch (e) {
      const code = toAppError(e).code;
      setError(code === 'invalid' ? t('admin.cal.invalid') : code === 'period_overlap' ? t('admin.cal.overlap') : errorText(e));
    }
  };

  const row = (edge: 'start' | 'end', day: string, key: 's' | 'e') => (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>{t(`admin.cal.${edge}`)}</Txt>
      <Txt>{dualDate(day, lang, hijriFirst)}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Step label={label(edge, 'earlier')} text={t('admin.cal.earlier')} disabled={delta[key] <= -MAX_MOVE} onPress={() => nudge(key, -1)} />
        <Step label={label(edge, 'later')} text={t('admin.cal.later')} disabled={delta[key] >= MAX_MOVE} onPress={() => nudge(key, 1)} />
      </View>
    </View>
  );

  return (
    <Card>
      <Txt variant="heading">{`${kind} ${t('admin.cal.year', { year })}`}</Txt>
      {p.adjusted ? <Txt variant="small" color={colors.accent}>{t('admin.cal.adjusted')}</Txt> : null}
      {row('start', startsOn, 's')}
      {row('end', endsOn, 'e')}
      {error ? <ErrorText text={error} /> : null}
      <Button
        label={t('admin.cal.saveNamed', { kind, year })}
        disabled={delta.s === 0 && delta.e === 0}
        loading={save.isPending}
        onPress={() => void submit()}
      />
    </Card>
  );
}

/** Ramadan and Eid dates, each movable by a day or two when the moon-sighting announcement differs. */
export function AdminCalendar() {
  const router = useRouter();
  const periods = useAdminPeriods();
  const body = () => {
    if (periods.isPending) return <Loading />;
    if (periods.isLoadingError) return <ErrorState code={periods.error.code} onRetry={() => void periods.refetch()} />;
    if (periods.data.length === 0) return <EmptyState title={t('admin.calendar')} />;
    return periods.data.map((p) => <PeriodCard key={`${p.id}-${p.startsOn}-${p.endsOn}`} p={p} />);
  };
  return (
    <Screen scroll>
      <Button label={t('admin.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/admin'))} />
      <Banner title={t('admin.calendar')} subtitle={t('admin.cal.hint')} />
      {body()}
    </Screen>
  );
}
