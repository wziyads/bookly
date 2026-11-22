import type { Lang } from '@/i18n';
import { AppError, toAppError } from '@/lib/errors';

import type {
  BookingStatus, BusinessDetail, BusinessSummary, Gender, GroupArrangement, MyBooking, Profile, ProfilePatch, Serves, Slot,
} from '../types';

type Num = number | string;
const num = (v: Num): number => Number(v);
const numOrNull = (v: Num | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));
const iso = (v: string): string => new Date(v).toISOString();
const hhmm = (t: string): string => t.slice(0, 5);

export interface SearchRow {
  business_id: string; name_ar: string; name_en: string; category_slug: string; city_id: string;
  district: string; serves: Serves; min_price: Num | null; has_female_staff: boolean; cover_path: string | null;
}
export function toBusinessSummary(r: SearchRow): BusinessSummary {
  return {
    id: r.business_id, nameAr: r.name_ar, nameEn: r.name_en, categorySlug: r.category_slug, cityId: r.city_id,
    district: r.district, serves: r.serves, minPrice: numOrNull(r.min_price), hasFemaleStaff: r.has_female_staff,
    coverPath: r.cover_path ?? null,
  };
}

export interface BusinessParts {
  business: {
    id: string; name_ar: string; name_en: string; category_slug: string; city_id: string; district: string;
    serves: Serves; description: string; address: string; phone: string | null; lat: number | null; lng: number | null;
    closes_for_prayer: boolean; prayer_minutes: number; max_days_ahead: number; cancel_free_hours: number;
    home_visits: boolean; home_fee: Num;
    /** 0034; read on its own (see isMissingColumn), absent on a database without group bookings. */
    group_bookings?: boolean;
  };
  sections: { id: string; gender: Gender }[];
  services: { id: string; section_id: string; name_ar: string; name_en: string; duration_min: number; price: Num; same_gender_staff: boolean; home_visit: boolean }[];
  staff: { id: string; section_id: string; name: string; title: string; gender: Gender; photo_path: string | null }[];
  staffServices: { staff_id: string; service_id: string }[];
  photos?: { path: string; sort_order: number }[];
  shifts: { staff_id: string; weekday: number; start_time: string; end_time: string; schedule: 'regular' | 'ramadan' }[];
}
export function toBusinessDetail(p: BusinessParts): BusinessDetail {
  const b = p.business;
  const sectionGender = new Map(p.sections.map((s) => [s.id, s.gender]));
  // A service or staff member whose section is unknown is dropped rather than guessed.
  const services = p.services.flatMap((s) => {
    const gender = sectionGender.get(s.section_id);
    return gender === undefined ? [] : [{
      id: s.id, sectionId: s.section_id, gender,
      nameAr: s.name_ar, nameEn: s.name_en, durationMin: s.duration_min, price: num(s.price), sameGenderStaff: s.same_gender_staff,
      homeVisit: s.home_visit === true,
    }];
  });
  const staff = p.staff.flatMap((m) => {
    const section = sectionGender.get(m.section_id);
    return section === undefined ? [] : [{
      id: m.id, sectionId: m.section_id, name: m.name, title: m.title, gender: m.gender, sectionGender: section,
      photoPath: m.photo_path,
      serviceIds: p.staffServices.filter((x) => x.staff_id === m.id).map((x) => x.service_id),
    }];
  });
  const staffIds = new Set(staff.map((m) => m.id));
  const seen = new Set<string>();
  const shifts: BusinessDetail['shifts'] = [];
  for (const s of p.shifts) {
    if (!staffIds.has(s.staff_id)) continue;
    const shift = { weekday: s.weekday, start: hhmm(s.start_time), end: hhmm(s.end_time), schedule: s.schedule };
    const key = `${shift.schedule}|${shift.weekday}|${shift.start}|${shift.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    shifts.push(shift);
  }
  return {
    id: b.id, nameAr: b.name_ar, nameEn: b.name_en, categorySlug: b.category_slug, cityId: b.city_id,
    district: b.district, serves: b.serves,
    minPrice: services.length ? Math.min(...services.map((s) => s.price)) : null,
    hasFemaleStaff: staff.some((m) => m.gender === 'female'),
    description: b.description, address: b.address, phone: b.phone, lat: b.lat, lng: b.lng,
    closesForPrayer: b.closes_for_prayer, prayerMinutes: b.prayer_minutes, maxDaysAhead: b.max_days_ahead,
    cancelFreeHours: b.cancel_free_hours, homeVisits: b.home_visits === true, homeFee: num(b.home_fee ?? 0),
    groupBookings: b.group_bookings === true, services, staff, shifts,
    photos: [...(p.photos ?? [])].sort((x, y) => x.sort_order - y.sort_order).map((x) => x.path),
    coverPath: [...(p.photos ?? [])].sort((x, y) => x.sort_order - y.sort_order)[0]?.path ?? null,
  };
}

export function toSlot(r: { slot_start: string; slot_end: string; staff_ids: string[] }): Slot {
  return { start: iso(r.slot_start), end: iso(r.slot_end), staffIds: r.staff_ids };
}

export interface MyBookingRow {
  id: string; business_id: string; business_name_ar: string; business_name_en: string; business_phone: string | null;
  district: string; cancel_free_hours: number; service_name_ar: string; service_name_en: string; staff_name: string;
  starts_at: string; ends_at: string; price: Num; status: BookingStatus; for_self: boolean; person_name: string;
  late_cancel: boolean; notes: string;
  at_home: boolean; travel_fee: Num; home_address: string | null; home_lat: number | null; home_lng: number | null;
  /** 0034: null for a single booking; absent on a database without group bookings. */
  group_id?: string | null; group_size?: number | null; group_arrangement?: string | null;
}
const arrangement = (v: string | null | undefined): GroupArrangement | null => (v === 'together' || v === 'sequence' ? v : null);
export function toMyBooking(r: MyBookingRow): MyBooking {
  return {
    id: r.id, businessId: r.business_id, businessNameAr: r.business_name_ar, businessNameEn: r.business_name_en,
    businessPhone: r.business_phone, district: r.district, cancelFreeHours: r.cancel_free_hours,
    serviceNameAr: r.service_name_ar, serviceNameEn: r.service_name_en, staffName: r.staff_name,
    start: iso(r.starts_at), end: iso(r.ends_at), price: num(r.price), status: r.status, forSelf: r.for_self,
    personName: r.person_name, lateCancel: r.late_cancel, notes: r.notes,
    atHome: r.at_home === true, travelFee: num(r.travel_fee ?? 0), homeAddress: r.home_address ?? null,
    groupId: r.group_id ?? null, groupSize: r.group_size ?? null, groupArrangement: arrangement(r.group_arrangement),
  };
}

/**
 * A column the database does not have yet (Postgres 42703, PostgREST PGRST204): this build reads a newer column on its
 * own and treats this answer as "off", so it keeps working against a database without that migration.
 */
export function isMissingColumn(e: unknown): boolean {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';
  return code === '42703' || code === 'PGRST204';
}

export interface ProfileRow {
  id: string; full_name: string; phone: string | null; gender: Gender | null; locale: string; hijri_first: boolean;
  consented_at: string | null;
  is_admin?: boolean | null;
}
export function toProfile(r: ProfileRow): Profile {
  const locale: Lang = r.locale === 'en' ? 'en' : 'ar';
  return {
    id: r.id, fullName: r.full_name, phone: r.phone, gender: r.gender, locale, hijriFirst: r.hijri_first,
    consentedAt: r.consented_at === null ? null : iso(r.consented_at), isAdmin: r.is_admin === true,
  };
}

/** Only the fields present in the patch; phone is never written. */
export function toProfileRow(p: ProfilePatch): Partial<Omit<ProfileRow, 'id' | 'phone' | 'is_admin'>> {
  const row: Partial<Omit<ProfileRow, 'id' | 'phone' | 'is_admin'>> = {};
  if (p.fullName !== undefined) row.full_name = p.fullName;
  if (p.gender !== undefined) row.gender = p.gender;
  if (p.locale !== undefined) row.locale = p.locale;
  if (p.hijriFirst !== undefined) row.hijri_first = p.hijriFirst;
  if (p.consentedAt !== undefined) row.consented_at = p.consentedAt;
  return row;
}

/** Errors from the sign-in calls: a wrong or expired code, too many requests, else the general mapping. */
export function authError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const o = (typeof e === 'object' && e !== null ? e : {}) as { status?: unknown; code?: unknown; message?: unknown; name?: unknown };
  const message = typeof o.message === 'string' ? o.message : '';
  if (o.status === 0 || o.name === 'AuthRetryableFetchError') return new AppError('network');
  if (o.status === 429 || o.code === 'over_sms_send_rate_limit' || o.code === 'over_request_rate_limit') return new AppError('rate_limited');
  if (o.code === 'otp_expired' || /expired or is invalid|invalid token|otp.*(expired|invalid)/i.test(message)) return new AppError('bad_code');
  return toAppError(e);
}
