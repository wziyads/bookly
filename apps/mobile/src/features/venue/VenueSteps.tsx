import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import type { VenueAvailabilityRow, VenueDetails, VenueType } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { listText } from '@/i18n/listText';
import { localName } from '@/lib/names';
import { Icon } from '@/theme/Icon';
import { Toggle } from '@/theme/Toggle';
import { minTouch, radius, raised, space, useTheme } from '@/theme/tokens';
import { EmptyState, ErrorText, Field, Txt } from '@/theme/ui';

import { TermsText } from './parts';
import { capacityOf, parseGuests } from './flowRules';
import { addonPriceText, endsNextDay, guestsText, placeVars, priceKindText, sar, sectionText, termsVersionText, wallRange } from './venueText';

/** One session of the day with its rows (one per offered section). */
export interface DaySession { sessionId: string; nameAr: string; nameEn: string; startTime: string; endTime: string; rows: VenueAvailabilityRow[] }
export const bySession = (rows: VenueAvailabilityRow[]): DaySession[] => {
  const out: DaySession[] = [];
  for (const r of rows) {
    const s = out.find((x) => x.sessionId === r.sessionId);
    if (s) s.rows.push(r);
    else out.push({ sessionId: r.sessionId, nameAr: r.sessionNameAr, nameEn: r.sessionNameEn, startTime: r.startTime, endTime: r.endTime, rows: [r] });
  }
  return out;
};

const stateText = (r: VenueAvailabilityRow) =>
  (r.free ? t('venue.free') : r.reason === 'taken' ? t('venue.taken') : r.reason === 'closed' ? t('venue.closed') : t('venue.unavailable'));

/** A selectable card: a radio (one session) or a checkbox (sections, add-ons). */
function Choice({ role, selected, disabled = false, label, hint, onPress, testID, children }: {
  role: 'radio' | 'checkbox'; selected: boolean; disabled?: boolean; label: string; hint?: string; onPress: () => void; testID?: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={role === 'radio' ? { selected, disabled } : { checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: minTouch, padding: space.md, gap: space.xs, borderRadius: radius.lg, borderWidth: selected ? 2 : 1,
        borderColor: selected ? colors.primary : colors.border, backgroundColor: colors.surface, opacity: disabled ? 0.6 : pressed ? 0.85 : 1,
        ...(selected ? raised(colors) : null),
      })}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
        <View style={{ flex: 1, gap: space.xs }}>{children}</View>
        <Icon name={selected ? 'check-circle' : role === 'radio' ? 'time' : 'add'} color={selected ? colors.primary : colors.muted} />
      </View>
    </Pressable>
  );
}

/** Step 2: the day's sessions, each section's price that day and whether it is free; a session with a free section can be chosen. */
export function SessionStep({ rows, sessionId, venueType, onSession }: {
  rows: VenueAvailabilityRow[]; sessionId: string | null; venueType?: VenueType | null; onSession: (id: string) => void;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const sessions = bySession(rows);
  if (sessions.length === 0) return <EmptyState title={t('venue.noRows')} />;
  const window = rows.find((r) => r.reason === 'too_soon' || r.reason === 'too_far')?.reason;
  return (
    <View style={{ gap: space.md }}>
      {window ? <ErrorText text={t(window === 'too_soon' ? 'venue.tooSoon' : 'venue.tooFar', placeVars(venueType))} /> : null}
      {!window && !rows.some((r) => r.free) ? <ErrorText text={t('venue.nothingFree')} /> : null}
      {sessions.map((s, i) => {
        const time = wallRange(s.startTime, s.endTime);
        const open = s.rows.some((r) => r.free);
        return (
          <Choice key={s.sessionId} testID={`session-${i}`} role="radio" selected={sessionId === s.sessionId} disabled={!open}
            label={t('venue.sessionA11y', { name: localName(s.nameAr, s.nameEn, lang), time })}
            hint={listText(s.rows.map((r) => t('venue.cellA11y', { section: sectionText(r.sectionGender), state: stateText(r), price: r.price === null ? priceKindText(r.priceKind) : sar(r.price) })))}
            onPress={() => onSession(s.sessionId)}>
            <Txt variant="heading">{localName(s.nameAr, s.nameEn, lang)}</Txt>
            <Txt>{time}</Txt>
            {endsNextDay(s.startTime, s.endTime) ? <Txt variant="small" color={colors.accent}>{t('venue.nextDay')}</Txt> : null}
            {s.rows.map((r) => (
              // Two lines for every section: one line held all of it only when the words were short.
              <View key={r.sectionId} style={{ paddingTop: space.xs }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.sm }}>
                  <Txt>{sectionText(r.sectionGender)}</Txt>
                  {r.price !== null ? <Txt>{sar(r.price)}</Txt> : null}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.sm }}>
                  <Txt variant="small" color={r.free ? colors.primary : colors.danger}>{stateText(r)}</Txt>
                  {/* A closed section has no price: its state says so already. */}
                  {r.priceKind !== 'closed' ? <Txt variant="small" muted>{priceKindText(r.priceKind)}</Txt> : null}
                </View>
              </View>
            ))}
          </Choice>
        );
      })}
    </View>
  );
}

/** Step 3: one or more of the chosen session's free sections. */
export function SectionsStep({ rows, sessionId, sectionIds, onToggle }: {
  rows: VenueAvailabilityRow[]; sessionId: string; sectionIds: string[]; onToggle: (id: string) => void;
}) {
  const free = rows.filter((r) => r.sessionId === sessionId && r.free);
  return (
    <View style={{ gap: space.md }}>
      <Txt muted>{t('venue.pickSections')}</Txt>
      {free.map((r) => {
        const line = t('venue.sectionLine', { price: sar(r.price ?? 0), guests: guestsText(r.capacity) });
        return (
          <Choice key={r.sectionId} role="checkbox" selected={sectionIds.includes(r.sectionId)} label={listText([sectionText(r.sectionGender), line])}
            onPress={() => onToggle(r.sectionId)}>
            <Txt variant="heading">{sectionText(r.sectionGender)}</Txt>
            <Txt muted>{line}</Txt>
            <Txt variant="small" muted>{priceKindText(r.priceKind)}</Txt>
          </Choice>
        );
      })}
    </View>
  );
}

/** Step 4: the guests, at most the chosen sections' capacity; the problem (if any) is returned for the continue button. */
export function guestsProblem(rows: VenueAvailabilityRow[], d: { sessionId: string | null; sectionIds: string[]; guests: string }): string | null {
  const n = parseGuests(d.guests);
  if (d.guests.trim() === '') return null;
  if (n === null) return t('venue.guestsInvalid');
  const max = capacityOf(rows, d);
  return n > max ? t('venue.guestsOver', { guests: guestsText(max) }) : null;
}
export function GuestsStep({ rows, draft, onGuests }: {
  rows: VenueAvailabilityRow[]; draft: { sessionId: string | null; sectionIds: string[]; guests: string }; onGuests: (v: string) => void;
}) {
  const problem = guestsProblem(rows, draft);
  return (
    <View style={{ gap: space.sm }}>
      <Field label={t('venue.guestsLabel')} value={draft.guests} onChangeText={onGuests} keyboardType="number-pad" maxLength={5} error={problem ?? undefined} />
      <Txt variant="small" muted>{t('venue.guestsMax', { guests: guestsText(capacityOf(rows, draft)) })}</Txt>
    </View>
  );
}

/** Step 5: optional add-ons, per booking or per guest (a per-guest one shows its amount for the guests). */
export function AddonsStep({ venue, addonIds, guests, onToggle }: {
  venue: Pick<VenueDetails, 'addons'>; addonIds: string[]; guests: number; onToggle: (id: string) => void;
}) {
  const lang = currentLang();
  return (
    <View style={{ gap: space.md }}>
      <Txt muted>{t('venue.addonsHint')}</Txt>
      {venue.addons.map((a) => {
        const name = localName(a.nameAr, a.nameEn, lang);
        const price = addonPriceText(a.price, a.perGuest);
        return (
          <Choice key={a.id} role="checkbox" selected={addonIds.includes(a.id)} label={listText([name, price])} onPress={() => onToggle(a.id)}>
            <Txt variant="heading">{name}</Txt>
            <Txt muted>{price}</Txt>
            {a.perGuest ? <Txt variant="small" muted>{t('venue.addonTotal', { amount: sar(Math.round(a.price * guests * 100) / 100), guests: guestsText(guests) })}</Txt> : null}
          </Choice>
        );
      })}
    </View>
  );
}

/** Step 6: the current terms (the full text one tap away) and the acceptance. */
export function TermsStep({ terms, venueType, accepted, onAccept }: {
  terms: NonNullable<VenueDetails['terms']>; venueType?: VenueType | null; accepted: boolean; onAccept: (v: boolean) => void;
}) {
  const version = termsVersionText(terms.version);
  return (
    <View style={{ gap: space.md }}>
      <Txt variant="small" muted>{version}</Txt>
      <TermsText body={terms.body} />
      <Toggle label={t('venue.accept', { version, ...placeVars(venueType) })} value={accepted} onChange={onAccept} hint={accepted ? undefined : t('venue.mustAccept')} />
    </View>
  );
}

