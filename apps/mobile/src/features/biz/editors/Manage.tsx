import { useRouter, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { editorSections } from '@/data/bizTypes';
import { VENUE } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { joinList } from '@/lib/separator';
import { formatSar } from '@/lib/money';
import { localName } from '@/lib/names';
import { useBizRooms, useBizServices, useBizSettings, useBizStaff } from '@/state/bizQueries';
import { Banner } from '@/theme/Banner';
import { minTouch, radius, space, useTheme, raised } from '@/theme/tokens';
import { Button, Loading, Screen, Txt } from '@/theme/ui';

import { useBiz } from '../BizGate';
import { Badge } from '../calendar/BizStatusBadge';
import { StatusBanner } from '../StatusBanner';
import { sectionLabel } from './SectionPicker';

function Section({ title, onAdd, children }: { title: string; onAdd?: () => void; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <Txt variant="heading">{title}</Txt>
        {onAdd ? <Button label={t('bizEd.add')} variant="secondary" onPress={onAdd} /> : null}
      </View>
      {children}
    </View>
  );
}

function Row({ title, detail, inactive, onPress }: { title: string; detail?: string; inactive: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={{ minHeight: minTouch, padding: space.md, gap: space.xs, borderRadius: radius.lg, backgroundColor: colors.surface, ...raised(colors) }}>
      <Txt>{title}</Txt>
      {detail ? <Txt variant="small" muted>{detail}</Txt> : null}
      {inactive ? <Badge icon="eye-off" label={t('bizEd.inactive')} color={colors.muted} /> : null}
    </Pressable>
  );
}

/**
 * The owner's list of what the business offers: services, team and rooms, each opening its editor. A closed business takes
 * on nothing new and has no hours or settings to change (0066); its lists and photos stay, to look at or to clear.
 */
export function Manage() {
  const router = useRouter();
  const lang = currentLang();
  const { business } = useBiz();
  const settings = useBizSettings(business.id);
  const services = useBizServices(business.id);
  const staff = useBizStaff(business.id);
  const rooms = useBizRooms(business.id);
  if (settings.isPending || services.isPending || staff.isPending || rooms.isPending) return <Loading />;
  const both = (settings.data?.sections.length ?? 0) > 1;
  // Section names only where the owner chooses sections (a pet clinic runs in one).
  const named = settings.data ? editorSections(settings.data).length > 1 : false;
  const sectionOf = (id: string) => {
    const s = settings.data?.sections.find((x) => x.id === id);
    return named && s ? sectionLabel(s.gender) : undefined;
  };
  // A venue is set up as a venue (0041): no services, working hours, closures or rooms.
  const venue = settings.data?.categorySlug === VENUE;
  const showRooms = !venue && (settings.data?.categorySlug === 'spa' || both || (rooms.data?.length ?? 0) > 0 || (services.data ?? []).some((s) => s.needsRoom));
  const closed = business.status === 'closed';
  const go = (pathname: '/biz/service/[id]' | '/biz/staff/[id]' | '/biz/room/[id]', id: string) => router.push({ pathname, params: { id } } as Href);
  const add = (pathname: Parameters<typeof go>[0]) => (closed ? undefined : () => go(pathname, 'new'));

  return (
    <Screen scroll>
      <Banner title={t('biz.tabs.manage')} />
      <StatusBanner status={business.status} />
      {venue ? (closed ? null : (
        <View style={{ gap: space.sm }}>
          <Txt variant="heading">{t('bizVenue.section')}</Txt>
          <Row title={t('bizVenue.settingsRow')} detail={t('bizVenue.settingsHint')} inactive={false} onPress={() => router.push('/biz/venue')} />
        </View>
      )) : (
      <Section title={t('bizEd.services')} onAdd={add('/biz/service/[id]')}>
        {(services.data ?? []).length === 0 ? <Txt muted>{t('bizEd.empty')}</Txt> : null}
        {(services.data ?? []).map((s) => (
          <Row key={s.id} title={localName(s.nameAr, s.nameEn, lang)} inactive={!s.active}
            detail={joinList([s.sizePrices ? t('card.from', { price: formatSar(s.price, lang) }) : formatSar(s.price, lang), sectionOf(s.sectionId)].filter((x): x is string => Boolean(x)), lang)}
            onPress={() => go('/biz/service/[id]', s.id)} />
        ))}
      </Section>
      )}
      <Section title={t('bizEd.staff')} onAdd={add('/biz/staff/[id]')}>
        {(staff.data ?? []).length === 0 ? <Txt muted>{t('bizEd.empty')}</Txt> : null}
        {(staff.data ?? []).map((m) => (
          <Row key={m.id} title={m.name} inactive={!m.active} detail={joinList([localName(m.title, m.titleEn, lang), sectionOf(m.sectionId)].filter((x): x is string => Boolean(x)), lang)}
            onPress={() => go('/biz/staff/[id]', m.id)} />
        ))}
      </Section>
      <View style={{ gap: space.sm }}>
        {venue || closed ? null : (
          <>
            <Txt variant="heading">{t('bizHours.title')}</Txt>
            {(staff.data ?? []).filter((m) => m.active).map((m) => (
              <Row key={m.id} title={t('bizHours.hoursOf', { name: m.name })} inactive={false} onPress={() => router.push({ pathname: '/biz/hours/[staffId]', params: { staffId: m.id } } as Href)} />
            ))}
            <Row title={t('bizHours.manageClosures')} inactive={false} onPress={() => router.push('/biz/closures' as Href)} />
          </>
        )}
        {closed ? null : <Row title={t('bizHours.manageSettings')} inactive={false} onPress={() => router.push('/biz/settings' as Href)} />}
        <Row title={t('bizPhotos.manage')} inactive={false} onPress={() => router.push('/biz/photos' as Href)} />
      </View>
      {showRooms ? (
        <Section title={t('bizEd.rooms')} onAdd={add('/biz/room/[id]')}>
          {(rooms.data ?? []).length === 0 ? <Txt muted>{t('bizEd.empty')}</Txt> : null}
          {(rooms.data ?? []).map((r) => (
            <Row key={r.id} title={r.name} inactive={!r.active} detail={sectionOf(r.sectionId)} onPress={() => go('/biz/room/[id]', r.id)} />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}
