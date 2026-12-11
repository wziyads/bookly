import { toLatinDigits } from '@/lib/digits';
import { AppError, toAppError } from '@/lib/errors';

import {
  cleanLicence,
  type BizBooking, type BizClient, type BizRoom, type BizService, type BizSettings, type BizStaff, type BusinessStatus, type MyBusiness,
  type ServiceInput, type SettingsPatch, type ShiftOverride, type ShiftRow, type StaffInvite, type TimeOff,
} from '../bizTypes';
import { toSizePrices } from '../pets';
import { PET_SEXES, PET_SIZES, PET_SPECIES, type BookingStatus, type Gender, type PetSex, type PetSize, type PetSpecies, type Serves } from '../types';

const iso = (t: string) => new Date(t).toISOString();
const num = (n: number | string) => (typeof n === 'number' ? n : Number(n));

/** HH:MM:SS (Postgres time) → HH:MM. */
export const wall = (t: string): string => t.slice(0, 5);

// Constraint and input errors the database raises without an APP: code.
const INVALID = new Set(['23514', '23502', '22P02', '22007', '22008', '22003', '22023']);

// A function the project does not have yet: PostgREST cannot find it (PGRST202), or Postgres has no such function (42883).
const MISSING_FUNCTION = new Set(['PGRST202', '42883']);

/**
 * A PostgREST error as an AppError: check and syntax failures are 'invalid', a refused RLS write is 'forbidden', a
 * function the project does not have yet is 'not_supported' (a screen may leave out what the project cannot do).
 */
export function pgError(e: unknown): AppError {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';
  const mapped = toAppError(e);
  if (mapped.code !== 'unknown') return mapped;
  if (INVALID.has(code)) return new AppError('invalid');
  if (code === '42501') return new AppError('forbidden');
  if (MISSING_FUNCTION.has(code)) return new AppError('not_supported');
  return mapped;
}

export interface MyBusinessRow { business_id: string; name_ar: string; name_en: string; status: string; role: string; staff_id: string | null; status_note?: string | null }
export const toMyBusiness = (r: MyBusinessRow, categorySlug: string | null = null): MyBusiness => ({
  id: r.business_id, nameAr: r.name_ar, nameEn: r.name_en, status: r.status as BusinessStatus,
  role: r.role === 'staff' ? 'staff' : 'owner', staffId: r.staff_id, statusNote: r.status_note ?? '', categorySlug,
});

const SETTINGS_COLS = 'id, name_ar, name_en, description, district, address, phone, lat, lng, category_slug, city_id, serves, '
  + 'cr_number, status, hide_staff_photos, closes_for_prayer, prayer_minutes, jumuah_minutes, slot_interval_min, min_notice_min, '
  + 'max_days_ahead, cancel_free_hours, home_visits, home_radius_km, home_fee, home_travel_min, group_bookings';
/** The settings columns; the English district and description (0063) only when the database has them. */
export const settingsCols = (enText: boolean): string => (enText ? `${SETTINGS_COLS}, district_en, description_en` : SETTINGS_COLS);
export interface SettingsRow {
  id: string; name_ar: string; name_en: string; description: string; district: string; address: string; phone: string | null;
  /** 0063; read only once it is live. */
  district_en?: string | null; description_en?: string | null;
  lat: number | null; lng: number | null; category_slug: string; city_id: string; serves: string; cr_number: string; status: string;
  hide_staff_photos: boolean; closes_for_prayer: boolean; prayer_minutes: number; jumuah_minutes: number; slot_interval_min: number;
  min_notice_min: number; max_days_ahead: number; cancel_free_hours: number;
  home_visits: boolean; home_radius_km: number; home_fee: number | string; home_travel_min: number;
  group_bookings: boolean;
}
/** `vetLicence` is read apart, for a pet clinic only (0037). */
export const toSettings = (r: SettingsRow, sections: { id: string; gender: string }[], vetLicence: string | null = null): BizSettings => ({
  id: r.id, nameAr: r.name_ar, nameEn: r.name_en, description: r.description, descriptionEn: r.description_en ?? '', district: r.district, districtEn: r.district_en ?? '', address: r.address,
  phone: r.phone, lat: r.lat, lng: r.lng, categorySlug: r.category_slug, cityId: r.city_id, serves: r.serves as Serves,
  crNumber: r.cr_number, status: r.status as BusinessStatus, hideStaffPhotos: r.hide_staff_photos, closesForPrayer: r.closes_for_prayer,
  prayerMinutes: r.prayer_minutes, jumuahMinutes: r.jumuah_minutes, slotIntervalMin: r.slot_interval_min, minNoticeMin: r.min_notice_min,
  maxDaysAhead: r.max_days_ahead, cancelFreeHours: r.cancel_free_hours,
  homeVisits: r.home_visits, homeRadiusKm: r.home_radius_km, homeFee: num(r.home_fee), homeTravelMin: r.home_travel_min,
  groupBookings: r.group_bookings === true, vetLicence,
  sections: sections.map((s) => ({ id: s.id, gender: s.gender as Gender })),
});

const SETTINGS_KEYS: Record<keyof SettingsPatch, string> = {
  nameAr: 'name_ar', crNumber: 'cr_number', nameEn: 'name_en', description: 'description', descriptionEn: 'description_en', district: 'district', districtEn: 'district_en', address: 'address', phone: 'phone', lat: 'lat', lng: 'lng',
  hideStaffPhotos: 'hide_staff_photos', closesForPrayer: 'closes_for_prayer', prayerMinutes: 'prayer_minutes',
  jumuahMinutes: 'jumuah_minutes', slotIntervalMin: 'slot_interval_min', minNoticeMin: 'min_notice_min',
  maxDaysAhead: 'max_days_ahead', cancelFreeHours: 'cancel_free_hours',
  homeVisits: 'home_visits', homeRadiusKm: 'home_radius_km', homeFee: 'home_fee', homeTravelMin: 'home_travel_min',
  groupBookings: 'group_bookings', vetLicence: 'vet_licence',
};
const EN_TEXT_KEYS: readonly string[] = ['descriptionEn', 'districtEn'];
/** Only the fields an owner may change; an empty phone clears it. The English text (0063) is written only when `enText`. */
export function toSettingsRow(p: SettingsPatch, enText = false): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, col] of Object.entries(SETTINGS_KEYS)) {
    if (!(k in p) || (!enText && EN_TEXT_KEYS.includes(k))) continue;
    const v = p[k as keyof SettingsPatch];
    out[col] = k === 'phone' && (v === '' || v === undefined) ? null
      : k === 'crNumber' ? toLatinDigits(v as string).replace(/\s/g, '')
      : k === 'nameAr' ? (v as string).trim()
      : k === 'vetLicence' ? cleanLicence(v as string | null) || null : v;
  }
  return out;
}

export const SERVICE_COLS = 'id, section_id, name_ar, name_en, duration_min, buffer_min, price, same_gender_staff, through_prayer, '
  + 'needs_room, active, home_visit, staff_services(staff_id)';
export interface ServiceRow {
  id: string; section_id: string; name_ar: string; name_en: string; duration_min: number; buffer_min: number; price: number | string;
  same_gender_staff: boolean; through_prayer: boolean; needs_room: boolean; active: boolean; home_visit: boolean;
  staff_services: { staff_id: string }[];
  /** 0037, read for pet clinics only. */
  size_prices?: unknown;
}
export const toBizService = (r: ServiceRow): BizService => ({
  id: r.id, sectionId: r.section_id, nameAr: r.name_ar, nameEn: r.name_en, durationMin: r.duration_min, bufferMin: r.buffer_min,
  price: num(r.price), sameGenderStaff: r.same_gender_staff, throughPrayer: r.through_prayer, needsRoom: r.needs_room,
  active: r.active, homeVisit: r.home_visit === true, staffIds: (r.staff_services ?? []).map((x) => x.staff_id),
  sizePrices: toSizePrices(r.size_prices),
});
/** The writable columns of a service (section and business are set on insert only); no `homeVisit` or `sizePrices` leaves it as saved. */
export const toServiceRow = (s: ServiceInput) => ({
  name_ar: s.nameAr.trim(), name_en: (s.nameEn ?? '').trim(), duration_min: s.durationMin, buffer_min: s.bufferMin, price: s.price,
  same_gender_staff: s.sameGenderStaff, through_prayer: s.throughPrayer, needs_room: s.needsRoom,
  ...(s.homeVisit === undefined ? null : { home_visit: s.homeVisit }),
  ...(s.sizePrices === undefined ? null : { size_prices: s.sizePrices }),
});

const STAFF_COLS = 'id, section_id, name, title, phone, gender, show_photo, photo_path, active, profile_id, staff_services(service_id)';
/** 0071's title_en is selected only when the database has it (STAFF_TITLE_EN_LIVE). */
export const staffCols = (titleEn: boolean): string => (titleEn ? STAFF_COLS.replace('title, ', 'title, title_en, ') : STAFF_COLS);
export interface StaffRow {
  id: string; section_id: string; name: string; title: string; title_en?: string | null; phone: string | null; gender: string; show_photo: boolean;
  photo_path: string | null; active: boolean; profile_id: string | null; staff_services: { service_id: string }[];
}
export const toBizStaff = (r: StaffRow): BizStaff => ({
  id: r.id, sectionId: r.section_id, name: r.name, title: r.title, titleEn: r.title_en ?? '', phone: r.phone, gender: r.gender as Gender, showPhoto: r.show_photo,
  photoPath: r.photo_path, active: r.active, linked: r.profile_id !== null, serviceIds: (r.staff_services ?? []).map((x) => x.service_id),
});

export const toBizRoom = (r: { id: string; section_id: string; name: string; active: boolean }): BizRoom =>
  ({ id: r.id, sectionId: r.section_id, name: r.name, active: r.active });

export const toShiftRow = (r: { staff_id: string; schedule: string; weekday: number; start_time: string; end_time: string }): ShiftRow =>
  ({ staffId: r.staff_id, schedule: r.schedule === 'ramadan' ? 'ramadan' : 'regular', weekday: r.weekday, start: wall(r.start_time), end: wall(r.end_time) });

export const toOverride = (r: { id: string; staff_id: string; day: string; start_time: string; end_time: string }): ShiftOverride =>
  ({ id: r.id, staffId: r.staff_id, day: r.day, start: wall(r.start_time), end: wall(r.end_time) });

export const toTimeOff = (r: { id: string; staff_id: string | null; starts_at: string; ends_at: string; reason: string }): TimeOff =>
  ({ id: r.id, staffId: r.staff_id, startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), reason: r.reason });

export interface BizBookingRow {
  id: string; service_id: string; service_name_ar: string; service_name_en: string; staff_id: string; staff_name: string;
  room_id: string | null; starts_at: string; ends_at: string; busy_until: string; status: string; source: string;
  person_first_name: string; person_name: string | null; person_phone: string | null; person_gender: string | null; notes: string | null;
  price: number | string; late_cancel: boolean; conflict: boolean;
  busy_from?: string; at_home: boolean; travel_fee: number | string; home_address?: string | null; home_lat?: number | null; home_lng?: number | null;
  /** 0034: null for a single booking; absent from client_history and on a database without group bookings. */
  group_id?: string | null; group_size?: number | null;
  /** 0037: the booked pet; its basics only for the owner and the booking's staff (client_history: the kind only). */
  pet_id?: string | null; pet_species?: string | null; pet_breed?: string | null; pet_size?: string | null; pet_sex?: string | null;
  pet_birth_date?: string | null;
  /** 0043: the booking is a venue's site visit; absent from client_history and before 0043. */
  site_visit?: boolean | null;
}
const listed = <T extends string>(list: readonly T[], v: string | null | undefined): T | null => (list.includes(v as T) ? (v as T) : null);
export const toBizBooking = (r: BizBookingRow): BizBooking => ({
  id: r.id, serviceId: r.service_id, serviceNameAr: r.service_name_ar, serviceNameEn: r.service_name_en, staffId: r.staff_id,
  staffName: r.staff_name, roomId: r.room_id, start: iso(r.starts_at), end: iso(r.ends_at), busyUntil: iso(r.busy_until),
  status: r.status as BookingStatus, source: r.source === 'walk_in' ? 'walk_in' : 'app', personFirstName: r.person_first_name,
  personName: r.person_name, personPhone: r.person_phone, personGender: (r.person_gender ?? null) as Gender | null, notes: r.notes,
  price: num(r.price), lateCancel: r.late_cancel, conflict: r.conflict,
  atHome: r.at_home === true, travelFee: num(r.travel_fee ?? 0), homeAddress: r.home_address ?? null,
  homeLat: r.home_lat ?? null, homeLng: r.home_lng ?? null, groupId: r.group_id ?? null, groupSize: r.group_size ?? null,
  busyFrom: iso(r.busy_from ?? r.starts_at), petId: r.pet_id ?? null,
  pet: r.pet_species ? {
    species: listed<PetSpecies>(PET_SPECIES, r.pet_species) ?? 'other', breed: r.pet_breed ?? null, size: listed<PetSize>(PET_SIZES, r.pet_size),
    sex: listed<PetSex>(PET_SEXES, r.pet_sex), birthDate: r.pet_birth_date ?? null,
  } : null,
  siteVisit: r.site_visit === true,
});

/** `visitor` came with 0054; a read before it has none, and nobody is a visitor then. */
export interface ClientRow {
  phone: string; name: string; visits: number; no_shows: number; upcoming: number; last_visit: string | null; note: string; visitor?: boolean | null;
}
export const toBizClient = (r: ClientRow): BizClient => ({
  phone: r.phone, name: r.name, visits: r.visits, noShows: r.no_shows, upcoming: r.upcoming,
  lastVisit: r.last_visit === null ? null : iso(r.last_visit), note: r.note, visitor: r.visitor === true,
});

export interface InviteRow { staff_id: string; business_id: string; business_name_ar: string; business_name_en: string; staff_name: string }
export const toInvite = (r: InviteRow): StaffInvite => ({
  staffId: r.staff_id, businessId: r.business_id, businessNameAr: r.business_name_ar, businessNameEn: r.business_name_en, staffName: r.staff_name,
});
