import { useRouter, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { SITE_VISIT_MINUTES, type BizStaff, type SiteVisitSettings as Saved } from '@/data/bizTypes';
import { sectionText } from '@/features/venue/venueText';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { localName } from '@/lib/names';
import { useBackend } from '@/state/BackendProvider';
import { useBizAction, useBizSettings, useBizStaff, useSiteVisits } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { Toggle } from '@/theme/Toggle';
import { space, useTheme } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { Block, CheckChip, SettingsRow } from './parts';

/**
 * Route /biz/site-visits (owner): a venue's site visits (0043) on or off, their length, who receives visitors (each in
 * their own section), and those people's hours, edited with the ordinary hours editor.
 */
export function SiteVisitSettings() {
  const router = useRouter();
  const { business } = useBiz();
  const visits = useSiteVisits(business.id);
  const staff = useBizStaff(business.id);
  const settings = useBizSettings(business.id);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/biz/venue'));
  const backButton = <Button label={t('bizCal.back')} variant="secondary" onPress={back} />;

  if (visits.isPending || staff.isPending || settings.isPending) return <Loading />;
  const failed = visits.error ?? staff.error ?? settings.error;
  if (failed) {
    return <Screen>{backButton}<ErrorState code={failed.code} onRetry={() => { void visits.refetch(); void staff.refetch(); void settings.refetch(); }} /></Screen>;
  }
  if (!visits.data?.supported) return <Screen>{backButton}<EmptyState title={t('bizVisit.unsupported')} /></Screen>;
  return <Form key={business.id} saved={visits.data} staff={staff.data ?? []} bothSections={(settings.data?.sections.length ?? 1) > 1} closesForPrayer={settings.data?.closesForPrayer ?? true} back={backButton} />;
}

function Form({ saved, staff, bothSections, closesForPrayer, back }: { saved: Saved; staff: BizStaff[]; bothSections: boolean; closesForPrayer: boolean; back: ReactNode }) {
  const router = useRouter();
  const { colors } = useTheme();
  const lang = currentLang();
  const backend = useBackend();
  const { business } = useBiz();
  const [on, setOn] = useState(saved.on);
  const [minutes, setMinutes] = useState(saved.minutes);
  const [chosen, setChosen] = useState<string[]>(saved.staffIds);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  // Only active staff can receive visitors (the server refuses anyone else).
  const active = staff.filter((m) => m.active);
  const save = useBizAction(business.id, () => backend.biz.setSiteVisits(business.id, {
    on, minutes, staffIds: chosen.filter((id) => active.some((m) => m.id === id)),
  }));

  const change = <T,>(set: (v: T) => void) => (v: T) => { setNote(null); set(v); };
  const toggle = (id: string) => { setNote(null); setChosen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])); };
  const submit = async () => {
    setNote(null);
    try {
      await save.mutateAsync(undefined);
      setNote({ text: t('bizVisit.saved'), ok: true });
    } catch (e) {
      setNote({ text: errorText(e), ok: false });
    }
  };
  // With two halls, each person receives visitors in their own (a staff member's gender is their section's at a venue).
  const label = (m: BizStaff) => (bothSections ? t('bizVisit.staffIn', { name: m.name, section: sectionText(m.gender) }) : m.name);
  const hosts = staff.filter((m) => saved.staffIds.includes(m.id));

  return (
    <Screen scroll>
      {back}
      <Banner title={t('bizVisit.title')} subtitle={localName(business.nameAr, business.nameEn, lang)} />
      <Txt muted>{t('bizVisit.hint')}</Txt>
      <Toggle label={t('bizVisit.on')} value={on} onChange={change(setOn)} hint={!on && saved.on ? t('bizVisit.offNote') : undefined} />
      {on ? (
        <>
          <View style={{ gap: space.xs }}>
            <Txt variant="small" muted>{t('bizVisit.length')}</Txt>
            <Segmented<number> label={t('bizVisit.length')} value={minutes} onChange={change(setMinutes)}
              options={SITE_VISIT_MINUTES.map((n) => ({ value: n, label: t('bizVisit.minutes', { n: localDigits(String(n), lang) }) }))} />
          </View>
          <Block title={t('bizVisit.staff')} hint={t('bizVisit.staffHint')}>
            {active.length === 0 ? <Txt muted>{t('bizVisit.noStaff')}</Txt> : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {active.map((m) => <CheckChip key={m.id} label={label(m)} checked={chosen.includes(m.id)} onPress={() => toggle(m.id)} />)}
              </View>
            )}
            <Button label={t('bizVisit.addStaff')} variant="secondary"
              onPress={() => router.push({ pathname: '/biz/staff/[id]', params: { id: 'new' } } as Href)} />
          </Block>
        </>
      ) : null}
      {note ? <Txt color={note.ok ? colors.primary : colors.danger}>{note.text}</Txt> : null}
      <Button label={t('bizVisit.save')} loading={save.isPending} onPress={() => void submit()} />

      {saved.on && hosts.length ? (
        <Block title={t('bizVisit.hours')} hint={t(closesForPrayer ? 'bizVisit.hoursHint' : 'bizVisit.hoursHintNoPrayer')}>
          {hosts.map((m) => (
            <SettingsRow key={m.id} title={t('bizVisit.hoursOf', { name: m.name })}
              onPress={() => router.push({ pathname: '/biz/hours/[staffId]', params: { staffId: m.id } } as Href)} />
          ))}
        </Block>
      ) : null}
    </Screen>
  );
}
