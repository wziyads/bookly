import type { BizVenueBooking } from '../bizTypes';
import type {
  Amenity, BookingStatus, Gender, VenueAddon, VenueAvailabilityRow, VenueBooking, VenuePriceKind, VenuePriceLine, VenueSection, VenueSession,
  VenueTerms, VenueType, VenueUnavailableReason,
} from '../types';
import { fromPrice, type VenueOverride } from '../venue';

// Rows of 0041's tables and functions. The customer backend reads them through the typed client, as these row types (each
// reply is checked against its row type when the app is built); the business backend (biz.ts) through the untyped one.

const num = (v: number | string | null | undefined): number => Number(v ?? 0);
const numOrNull = (v: number | string | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));
/** "19:00:00" → "19:00". */
const hhmm = (t: string): string => t.slice(0, 5);
const iso = (s: string): string => new Date(s).toISOString();
const isoOrNull = (s: string | null): string | null => (s ? iso(s) : null);

export const VENUE_SECTION_COLS = 'id, gender, capacity';
export interface VenueSectionRow { id: string; gender: string; capacity: number | null }
export const toVenueSection = (r: VenueSectionRow): VenueSection => ({ id: r.id, gender: r.gender as Gender, capacity: r.capacity });
/** Men's first, as the database orders sections (its gender type lists male first). */
export const sortSections = (rows: VenueSection[]): VenueSection[] => [...rows].sort((a, b) => Number(a.gender === 'female') - Number(b.gender === 'female'));

export const VENUE_SESSION_COLS = 'id, name_ar, name_en, start_time, end_time, active';
export interface VenueSessionRow { id: string; name_ar: string; name_en: string | null; start_time: string; end_time: string; active: boolean }
export const VENUE_PRICE_COLS = 'session_id, section_id, weekday_price, weekend_price';
export interface VenuePriceRow { session_id: string; section_id: string; weekday_price: number | string; weekend_price: number | string }
/** Sessions with their sections' base prices and "from" price, by start time then name (as venue_availability). */
export function toVenueSessions(rows: VenueSessionRow[], prices: VenuePriceRow[], sections: VenueSection[]): VenueSession[] {
  return rows.map((r) => {
    const own = prices.filter((p) => p.session_id === r.id).map((p) => ({ sectionId: p.section_id, weekday: num(p.weekday_price), weekend: num(p.weekend_price) }));
    const session = { id: r.id, nameAr: r.name_ar, nameEn: r.name_en ?? '', start: hhmm(r.start_time), end: hhmm(r.end_time), active: r.active, prices: own };
    return { ...session, fromPrice: fromPrice(session, sections) };
  }).sort((a, b) => a.start.localeCompare(b.start) || a.nameAr.localeCompare(b.nameAr) || a.id.localeCompare(b.id));
}

export const VENUE_ADDON_COLS = 'id, name_ar, name_en, price, per_guest, active';
export interface VenueAddonRow { id: string; name_ar: string; name_en: string | null; price: number | string; per_guest: boolean; active: boolean }
export const toVenueAddon = (r: VenueAddonRow): VenueAddon => ({
  id: r.id, nameAr: r.name_ar, nameEn: r.name_en ?? '', price: num(r.price), perGuest: r.per_guest, active: r.active,
});

export const VENUE_TERMS_COLS = 'id, version, body, created_at';
export interface VenueTermsRow { id: string; version: number; body: string; created_at: string }
export const toVenueTerms = (r: VenueTermsRow): VenueTerms => ({ id: r.id, version: r.version, body: r.body, createdAt: iso(r.created_at) });

export const VENUE_OVERRIDE_COLS = 'id, starts_on, ends_on, session_id, section_id, closed, price, label';
export interface VenueOverrideRow {
  id: string; starts_on: string; ends_on: string; session_id: string | null; section_id: string | null; closed: boolean; price: number | string | null; label: string | null;
}
export const toVenueOverride = (r: VenueOverrideRow): VenueOverride => ({
  id: r.id, startsOn: r.starts_on, endsOn: r.ends_on, sessionId: r.session_id, sectionId: r.section_id, closed: r.closed,
  price: numOrNull(r.price), label: r.label ?? '',
});

export interface VenueAvailabilityDbRow {
  session_id: string; session_name_ar: string; session_name_en: string | null; start_time: string; end_time: string; starts_at: string; ends_at: string;
  section_id: string; section_gender: string; capacity: number; price: number | string | null; price_kind: string; free: boolean; reason: string | null;
}
export const toVenueAvailability = (r: VenueAvailabilityDbRow): VenueAvailabilityRow => ({
  sessionId: r.session_id, sessionNameAr: r.session_name_ar, sessionNameEn: r.session_name_en ?? '', startTime: hhmm(r.start_time),
  endTime: hhmm(r.end_time), start: iso(r.starts_at), end: iso(r.ends_at), sectionId: r.section_id, sectionGender: r.section_gender as Gender,
  capacity: r.capacity, price: numOrNull(r.price), priceKind: r.price_kind as VenuePriceKind, free: r.free, reason: (r.reason ?? null) as VenueUnavailableReason | null,
});

/** A stored price line (jsonb), checked loosely: anything that is not a section or an add-on line is left out. */
export function toPriceLines(raw: unknown): VenuePriceLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((l): VenuePriceLine[] => {
    if (typeof l !== 'object' || l === null) return [];
    const o = l as Record<string, unknown>;
    if (o.type === 'section') {
      return [{ type: 'section', sectionId: String(o.section_id), gender: o.gender as Gender, priceKind: o.price_kind as VenuePriceKind, amount: num(o.amount as number) }];
    }
    if (o.type === 'addon') {
      return [{ type: 'addon', addonId: String(o.addon_id), nameAr: String(o.name_ar ?? ''), nameEn: String(o.name_en ?? ''), unitPrice: num(o.unit_price as number),
        perGuest: o.per_guest === true, quantity: num(o.quantity as number), amount: num(o.amount as number) }];
    }
    return [];
  });
}

export interface MyVenueBookingRow {
  id: string; business_id: string; business_name_ar: string; business_name_en: string | null; business_phone: string | null; district: string | null;
  /** 0063; absent before it. */
  district_en?: string | null;
  venue_type: string | null; cancel_free_hours: number; session_id: string; session_name_ar: string; session_name_en: string | null; event_date: string;
  starts_at: string; ends_at: string; status: string; guests: number; price_lines: unknown; total: number | string; notes: string | null;
  terms_id: string | null; terms_version: number | null; terms_accepted_at: string | null; late_cancel: boolean; cancelled_at: string | null; created_at: string;
}
export const toVenueBooking = (r: MyVenueBookingRow): VenueBooking => ({
  id: r.id, businessId: r.business_id, businessNameAr: r.business_name_ar, businessNameEn: r.business_name_en ?? '', businessPhone: r.business_phone,
  district: r.district ?? '', districtEn: r.district_en ?? '', venueType: (r.venue_type ?? null) as VenueType | null, cancelFreeHours: r.cancel_free_hours, sessionId: r.session_id,
  sessionNameAr: r.session_name_ar, sessionNameEn: r.session_name_en ?? '', day: r.event_date, start: iso(r.starts_at), end: iso(r.ends_at),
  status: r.status as BookingStatus, guests: r.guests, priceLines: toPriceLines(r.price_lines), total: num(r.total), notes: r.notes ?? '',
  termsId: r.terms_id, termsVersion: r.terms_version, termsAcceptedAt: isoOrNull(r.terms_accepted_at), lateCancel: r.late_cancel,
  cancelledAt: isoOrNull(r.cancelled_at), createdAt: iso(r.created_at),
});

export interface BizVenueBookingRow {
  id: string; session_id: string; session_name_ar: string; session_name_en: string | null; event_date: string; starts_at: string; ends_at: string;
  status: string; person_first_name: string | null; person_name: string | null; person_phone: string | null; guests: number; price_lines: unknown;
  total: number | string; notes: string | null; terms_version: number | null; terms_accepted_at: string | null; late_cancel: boolean;
  cancelled_at: string | null; created_at: string;
}
/** A business's venue booking; the name, number and notes are null for staff (as the server sends them). */
export const toBizVenueBooking = (r: BizVenueBookingRow): BizVenueBooking => ({
  id: r.id, sessionId: r.session_id, sessionNameAr: r.session_name_ar, sessionNameEn: r.session_name_en ?? '', day: r.event_date,
  start: iso(r.starts_at), end: iso(r.ends_at), status: r.status as BookingStatus, personFirstName: r.person_first_name ?? '',
  personName: r.person_name, personPhone: r.person_phone, guests: r.guests, priceLines: toPriceLines(r.price_lines), total: num(r.total),
  notes: r.notes, termsVersion: r.terms_version, termsAcceptedAt: isoOrNull(r.terms_accepted_at), lateCancel: r.late_cancel,
  cancelledAt: isoOrNull(r.cancelled_at), createdAt: iso(r.created_at),
});

export const toAmenities = (v: unknown): Amenity[] => (Array.isArray(v) ? (v as Amenity[]) : []);
