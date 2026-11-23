import type { Amenity, Gender, VenuePriceKind, VenuePriceLine, VenueType } from '@/data/types';
import { endsNextDay } from '@/data/venue';
import { currentLang, t } from '@/i18n';
import { countText } from '@/i18n/count';
import { formatTime, formatWallTime } from '@/lib/dates';
import { formatSar } from '@/lib/money';
import { localDigits } from '@/lib/digits';
import { localName } from '@/lib/names';

export const venueTypeText = (v: VenueType): string => t(`venue.type.${v}`);
/**
 * How a customer text names the place: «القاعة» / «الاستراحة» / «الشاليه» by the venue's type, «مكان الحجز» when it has
 * not set one. Spread into t(): `{{place}}` mid-sentence, `{{placeLabel}}` as a label.
 */
export const placeVars = (v: VenueType | null | undefined): { place: string; placeLabel: string } => ({
  place: t(`venue.place.${v ?? 'none'}`), placeLabel: t(`venue.placeLabel.${v ?? 'none'}`),
});
/** «حجز قاعة» / «حجز استراحة» / «حجز شاليه», or «حجز مناسبة» for a venue without a type. */
export const bookingOfText = (v: VenueType | null | undefined): string => t(`venue.bookingOf.${v ?? 'none'}`);
export const amenityText = (a: Amenity): string => t(`venue.amenity.${a}`);
export const sectionText = (g: Gender): string => t(`venue.section.${g}`);
export const priceKindText = (k: VenuePriceKind): string => t(`venue.kind.${k}`);
/** «٣٠٠ ضيف», «ضيفين», «٢٥٠ ضيفًا»: the count and its noun agree in Arabic. */
export const guestsText = (n: number): string => countText('venue.guests', n);
export const sar = (n: number): string => formatSar(n, currentLang());

/** A session's wall times, "٧:٠٠ م – ١:٠٠ ص". */
export const wallRange = (start: string, end: string): string =>
  t('venue.sessionTime', { start: formatWallTime(start, currentLang()), end: formatWallTime(end, currentLang()) });
/** A booking's times from its ISO start and end. */
export const isoRange = (start: string, end: string): string =>
  t('venue.sessionTime', { start: formatTime(start, currentLang()), end: formatTime(end, currentLang()) });
/** Whether a booking's session ends on a later date than it starts (Riyadh). */
export const isoEndsNextDay = (start: string, end: string): boolean =>
  Date.parse(end) - Date.parse(start) > 0 && new Date(Date.parse(end) + 3 * 3_600_000).toISOString().slice(0, 10)
    !== new Date(Date.parse(start) + 3 * 3_600_000).toISOString().slice(0, 10);
export { endsNextDay };

/** A price line's label: the section and its kind of price, or the add-on and how many. */
export function lineLabel(l: VenuePriceLine): string {
  if (l.type === 'section') return t('venue.lineSection', { section: sectionText(l.gender), kind: priceKindText(l.priceKind) });
  return t('venue.lineAddon', { name: localName(l.nameAr, l.nameEn, currentLang()), qty: localDigits(String(l.quantity), currentLang()) });
}
/** An add-on's price with its unit: «٢٥ ر.س لكل ضيف». */
export const addonPriceText = (price: number, perGuest: boolean): string =>
  t('venue.addonPrice', { price: sar(price), unit: t(perGuest ? 'venue.perGuest' : 'venue.perBooking') });
export const termsVersionText = (n: number): string => t('venue.termsVersion', { n: localDigits(String(n), currentLang()) });
