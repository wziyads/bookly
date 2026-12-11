import type { SupabaseClient } from '@supabase/supabase-js';

import { CITY_PRAYER_DAYS, prayerRows } from '@/lib/cityPrayer';
import { riyadhDay } from '@/lib/dates';
import { AppError } from '@/lib/errors';

import type { AdminBackend } from '../adminBackend';
import type { AdminBusiness, AdminBusinessReport, AdminCity, AdminPeriod, AdminReview, PeriodKind } from '../adminTypes';
import type { BusinessStatus } from '../bizTypes';
import { BUSINESS_REPORT_REASONS, REVIEW_REPORT_REASONS, type BusinessReportReason, type ReviewReportReason, type Serves, type VenueType } from '../types';
import { pgError } from './bizMappers';
import type { Client } from './client';
import type { Database } from './database.types';
import { orNull } from './rpcArgs';

interface Reply { data: unknown; error: unknown; status?: number }
function ok<T>(r: Reply): T {
  if (r.error) {
    if (r.status === 401) throw new AppError('auth_required');
    throw pgError(r.error);
  }
  return r.data as T;
}
const iso = (s: string) => new Date(s).toISOString();

export interface AdminReviewRow {
  review_id: string; business_id: string; business_name_ar: string; business_name_en: string; rating: number; body: string;
  author: string; created_at: string; reply: string | null; hidden: boolean;
  /** 0049; absent before it. */
  service_name_ar?: string | null; service_name_en?: string | null;
  /** 0067; absent before it. */
  reports?: number | null; reasons?: string[] | null; author_blocked?: boolean | null;
}
export const toAdminReview = (r: AdminReviewRow): AdminReview => ({
  id: r.review_id, businessId: r.business_id, businessNameAr: r.business_name_ar, businessNameEn: r.business_name_en,
  rating: r.rating, body: r.body, author: r.author, createdAt: iso(r.created_at), reply: r.reply, hidden: r.hidden,
  serviceNameAr: r.service_name_ar ?? '', serviceNameEn: r.service_name_en ?? '',
  reports: r.reports ?? 0, reasons: (r.reasons ?? []).filter((x): x is ReviewReportReason => (REVIEW_REPORT_REASONS as readonly string[]).includes(x)),
  authorBlocked: r.author_blocked === true,
});

/** 0068: one approved business with open reports; no reporter in it. */
export interface AdminBusinessReportRow { business_id: string; name_ar: string; name_en: string; reports: number; reasons: string[] | null }
export const toAdminBusinessReport = (r: AdminBusinessReportRow): AdminBusinessReport => ({
  businessId: r.business_id, nameAr: r.name_ar, nameEn: r.name_en, reports: r.reports,
  reasons: (r.reasons ?? []).filter((x): x is BusinessReportReason => (BUSINESS_REPORT_REASONS as readonly string[]).includes(x)),
});

export interface AdminBusinessRow {
  business_id: string; name_ar: string; name_en: string; category_slug: string; city_id: string; district: string; serves: string;
  status: string; status_note: string; cr_number: string; phone: string | null; owner_name: string; owner_phone: string | null;
  services: number; staff: number; photos: number; upcoming: number; created_at: string;
  /** 0063; absent before it. */
  district_en?: string | null;
  /** 0037; absent before it. */
  vet_licence?: string | null;
  /** 0041; absent before it. */
  venue_type?: string | null;
  status_changed_at?: string | null;
}
export const toAdminBusiness = (r: AdminBusinessRow): AdminBusiness => ({
  id: r.business_id, nameAr: r.name_ar, nameEn: r.name_en, categorySlug: r.category_slug, cityId: r.city_id, district: r.district, districtEn: r.district_en ?? '',
  serves: r.serves as Serves, status: r.status as BusinessStatus, statusNote: r.status_note, crNumber: r.cr_number, phone: r.phone,
  ownerName: r.owner_name, ownerPhone: r.owner_phone, services: r.services, staff: r.staff, photos: r.photos, upcoming: r.upcoming,
  createdAt: iso(r.created_at), vetLicence: r.vet_licence ?? null, venueType: (r.venue_type ?? null) as VenueType | null,
  statusChangedAt: r.status_changed_at ? iso(r.status_changed_at) : null,
});
export interface PeriodRow { id: string; kind: string; hijri_year: number; starts_on: string; ends_on: string; adjusted: boolean }
export const toAdminPeriod = (r: PeriodRow): AdminPeriod => ({
  id: r.id, kind: r.kind as PeriodKind, hijriYear: r.hijri_year, startsOn: r.starts_on, endsOn: r.ends_on, adjusted: r.adjusted,
});
interface CityRow { id: string; slug: string; name_ar: string; name_en: string; lat: number; lng: number }
const toAdminCity = (r: CityRow): AdminCity => ({ id: r.id, slug: r.slug, nameAr: r.name_ar, nameEn: r.name_en, lat: r.lat, lng: r.lng });

type Fns = Database['public']['Functions'];

/**
 * The live admin backend: admin_* database functions; plain reads check is_admin() first so non-admins get 'forbidden'.
 * `reports`: the database has 0067; without it the three report tools refuse (`unavailable`) and p_reported is never sent.
 * `businessReports`: the database has 0068; without it the two business tools refuse (`unavailable`).
 */
export function createSupabaseAdminBackend(client: Client, userId: () => Promise<string>, now: () => Date = () => new Date(), reports = false, businessReports = false): AdminBackend {
  const db = client as unknown as SupabaseClient;
  // Each function's name and arguments are checked against the generated types at build time: a wrong name, a missing or
  // unknown argument or a wrong type fails it. Arguments added only sometimes (a conditional spread) are not checked by
  // that, so each such conditional, both of its sides, says `satisfies Partial<...>`. The rows are read as the row types
  // above (AdminBusinessRow and so on), which say which columns can be null; the generated types do not, for a function's
  // columns.
  const rpc = async <F extends keyof Fns>(fn: F, args: Fns[F]['Args']): Promise<Fns[F]['Returns']> => {
    await userId();
    return ok<Fns[F]['Returns']>(await db.rpc(fn, args));
  };
  const mustBeAdmin = async () => {
    if (!(await rpc('is_admin', {}))) throw new AppError('forbidden');
  };

  return {
    async listBusinesses(status) {
      return ((await rpc('admin_businesses', status ? { p_status: status } : {})) as AdminBusinessRow[]).map(toAdminBusiness);
    },
    async setBusinessStatus(id, status, note = '', seen) {
      // The details shown go only when given (0052); without them, the call is the three-argument one old builds make.
      await rpc('admin_set_business_status', {
        p_business_id: id, p_status: status, p_note: note,
        ...((seen ? { p_name_ar: seen.nameAr, p_cr_number: seen.crNumber, p_vet_licence: seen.vetLicence } : {}) satisfies Partial<Fns['admin_set_business_status']['Args']>),
      });
    },
    async listPeriods() {
      await mustBeAdmin();
      const rows = ok<PeriodRow[]>(await db.from('calendar_periods').select('id, kind, hijri_year, starts_on, ends_on, adjusted').order('starts_on'));
      return rows.map(toAdminPeriod);
    },
    async setPeriod(id, startsOn, endsOn) {
      await rpc('admin_set_period', { p_id: id, p_starts_on: startsOn, p_ends_on: endsOn });
    },
    async listCities() {
      await mustBeAdmin();
      return ok<CityRow[]>(await db.from('cities').select('id, slug, name_ar, name_en, lat, lng').order('name_en')).map(toAdminCity);
    },
    async saveCity(input) {
      await userId();
      let moved = true;
      if (input.id) {
        const rows = ok<CityRow[]>(await db.from('cities').select('id, slug, name_ar, name_en, lat, lng').eq('id', input.id));
        if (rows.length === 0) throw new AppError('not_found');
        moved = rows[0].lat !== input.lat || rows[0].lng !== input.lng;
      }
      // Only computed when the database will accept the city (coordinates in range), to keep a bad entry cheap.
      const inSaudi = input.lat >= 16 && input.lat <= 33 && input.lng >= 34 && input.lng <= 56;
      const prayer = moved && inSaudi ? prayerRows({ lat: input.lat, lng: input.lng }, riyadhDay(now()), CITY_PRAYER_DAYS) : null;
      return rpc('admin_save_city', {
        p_id: orNull(input.id), p_slug: input.slug, p_name_ar: input.nameAr, p_name_en: input.nameEn, p_lat: input.lat, p_lng: input.lng,
        p_prayer: prayer, // null when the city did not move (its prayer times stay) or is outside Saudi Arabia (refused)
      });
    },
    async saveCategory(slug, nameAr, nameEn) {
      await rpc('admin_save_category', { p_slug: slug, p_name_ar: nameAr, p_name_en: nameEn });
    },
    async listReviews(hidden, offset = 0, reported) {
      if (reported && !reports) throw new AppError('unavailable');
      const rows = (await rpc('admin_reviews', {
        ...((hidden === undefined ? {} : { p_hidden: hidden }) satisfies Partial<Fns['admin_reviews']['Args']>), p_limit: 50, p_offset: offset,
        ...((reported ? { p_reported: true } : {}) satisfies Partial<Fns['admin_reviews']['Args']>),
      })) as AdminReviewRow[];
      return rows.map(toAdminReview);
    },
    async setReviewHidden(id, hidden) {
      await rpc('admin_set_review_hidden', { p_review_id: id, p_hidden: hidden });
    },
    async keepReview(id) {
      if (!reports) throw new AppError('unavailable');
      await rpc('admin_keep_review', { p_review_id: id });
    },
    async removeReviewReply(id) {
      if (!reports) throw new AppError('unavailable');
      await rpc('admin_remove_reply', { p_review_id: id });
    },
    async setReviewerBlocked(id, blocked) {
      if (!reports) throw new AppError('unavailable');
      await rpc('admin_set_reviewer_blocked', { p_review_id: id, p_blocked: blocked });
    },
    async listBusinessReports() {
      if (!businessReports) throw new AppError('unavailable');
      return ((await rpc('admin_business_reports', {})) as AdminBusinessReportRow[]).map(toAdminBusinessReport);
    },
    async keepBusiness(id) {
      if (!businessReports) throw new AppError('unavailable');
      await rpc('admin_keep_business', { p_business_id: id });
    },
  };
}
