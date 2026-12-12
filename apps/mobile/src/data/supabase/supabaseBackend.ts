import { riyadhDay } from '@/lib/dates';
import { AppError, toAppError } from '@/lib/errors';

import { MY_BOOKINGS_PAGE, PUSH_TOKEN, type Backend } from '../backend';
import { cleanPet, cleanRecord, petProblem, recordProblem } from '../pets';
import { isPetClinic, isVenue, type Gender, type Profile, type Session } from '../types';
import { isVenueDay } from '../venue';
import { createSupabaseBusinessBackend } from './biz';
import { CLOSE_BUSINESS_LIVE } from './closeBusiness';
import { EN_TEXT_LIVE } from './enText';
import { STAFF_TITLE_EN_LIVE } from './staffTitleEn';
import { pgError } from './bizMappers';
import { createSupabaseAdminBackend } from './admin';
import { BUSINESS_REPORTS_LIVE } from './businessReports';
import { REVIEW_REPORTS_LIVE } from './reviewReports';
import { WAITING_LIVE } from './waiting';
import { toMyReview, toReview, type MyReviewRow, type ReviewRow } from './reviewRows';
import { createSupabaseClient, type Client } from './client';
import type { Database, TablesInsert, TablesUpdate } from './database.types';
import { orNull } from './rpcArgs';
import {
  sortSections, toAmenities, toVenueAddon, toVenueAvailability, toVenueBooking, toVenueSection, toVenueSessions, toVenueTerms, VENUE_ADDON_COLS,
  VENUE_PRICE_COLS, VENUE_SECTION_COLS, VENUE_SESSION_COLS, VENUE_TERMS_COLS,
  type MyVenueBookingRow, type VenueAddonRow, type VenueAvailabilityDbRow, type VenuePriceRow, type VenueSectionRow, type VenueSessionRow,
  type VenueTermsRow,
} from './venueRows';
import {
  authError, PET_COLS, toBusinessDetail, toBusinessSummary, toMyBooking, toPet, toPetRecord, toProfile, toProfileRow, toSlot,
  type BusinessParts, type MyBookingRow, type PetRecordRow, type PetRow, type ProfileRow, type SearchRow,
} from './mappers';

const PROFILE_COLS = 'id, full_name, phone, gender, locale, hijri_first, consented_at, is_admin';
const BUSINESS_COLS = 'id, name_ar, name_en, category_slug, city_id, district, serves, description, address, phone, lat, lng, closes_for_prayer, prayer_minutes, max_days_ahead, cancel_free_hours, home_visits, home_fee, home_radius_km, group_bookings';
const isDay = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

interface Reply<T> { data: T | null; error: { message?: string } | null; status?: number }

/** Unwraps a PostgREST reply; any failure becomes an AppError (401 means no session). */
function ok<T>(r: Reply<T>): T {
  if (r.error) {
    if (r.status === 401) throw new AppError('auth_required');
    throw toAppError(r.error);
  }
  return r.data as T;
}

/**
 * Like ok, but through pgError (a check failure is 'invalid'): the pet, pet-record and venue calls. As with ok, a reply's
 * rows must fit the row type they are read as, so a renamed or dropped column fails the build (see Selected).
 */
function okPg<T>(r: { data: T | null; error: unknown; status?: number }): T {
  if (r.error) {
    if (r.status === 401) throw new AppError('auth_required');
    throw pgError(r.error);
  }
  return r.data as T;
}
/**
 * A function's arguments as the generated types have them. The typed client checks a call's name, its required arguments and
 * their types, but not an unknown or misspelled key (it infers the arguments), so the calls typed later (0037 to 0041, 0067
 * to 0069) say `satisfies Args<...>`: an argument the database renames or drops then fails the build too.
 */
type Args<F extends keyof Database['public']['Functions']> = Database['public']['Functions'][F]['Args'];
/**
 * A table's column. order() also takes any string (for a referenced table's column), so a misspelled order column would
 * still build: each pet and venue order column says `satisfies Col<...>` (the older cities, categories and services ones
 * do not yet: see the follow-ups doc).
 */
type Col<T extends keyof Database['public']['Tables']> = keyof Database['public']['Tables'][T]['Row'];
/**
 * A query's rows, for a select whose rows okPg's row type would otherwise set. The typed client infers a call's result
 * from where its reply goes, so a select that ends the query, or a single() or maybeSingle(), would take okPg's row type
 * and a misspelled column would still build. A select that ends the query names its columns as its type argument
 * (`.select<typeof COLS>(COLS)`); a query before single() or maybeSingle() says `satisfies Selected<Row>`; the pets insert,
 * which is both, has both.
 */
type Selected<T> = PromiseLike<{ data: T[] | null }>;

/** An update or delete that matched no row: the row is gone or not the caller's. */
function one<T>(rows: T[]): T {
  if (rows.length === 0) throw new AppError('not_found');
  return rows[0];
}

/** Runs a Backend method body so that only AppError ever escapes. */
async function guard<T>(fn: () => Promise<T>, map: (e: unknown) => AppError = toAppError): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw map(e);
  }
}

const toSession = (u: { id: string; phone?: string | null }): Session => ({
  userId: u.id,
  phone: u.phone ? (u.phone.startsWith('+') ? u.phone : `+${u.phone}`) : '',
});

/** `client` and `opts` are for tests only: they replace the real client and the gates (0063: EN_TEXT_LIVE; 0066: CLOSE_BUSINESS_LIVE; 0067: REVIEW_REPORTS_LIVE; 0068: BUSINESS_REPORTS_LIVE; 0069: WAITING_LIVE; 0071: STAFF_TITLE_EN_LIVE). */
export function createSupabaseBackend(url: string, key: string, client?: Client, opts: { enText?: boolean; closeBusiness?: boolean; reviewReports?: boolean; businessReports?: boolean; waiting?: boolean; staffTitleEn?: boolean } = {}): Backend {
  const enText = opts.enText ?? EN_TEXT_LIVE;
  const staffTitleEn = opts.staffTitleEn ?? STAFF_TITLE_EN_LIVE;
  const closeBusiness = opts.closeBusiness ?? CLOSE_BUSINESS_LIVE;
  const reviewReports = opts.reviewReports ?? REVIEW_REPORTS_LIVE;
  const businessReports = opts.businessReports ?? BUSINESS_REPORTS_LIVE;
  const waiting = opts.waiting ?? WAITING_LIVE;
  const db = client ?? createSupabaseClient(url, key);
  const PETS = 'pets';
  /** Signed URLs for pet photos in the private pets bucket; a failure leaves them out (the pets still show). */
  const petUrls = async (paths: string[]): Promise<Record<string, string>> => {
    if (paths.length === 0) return {};
    const { data, error } = await db.storage.from(PETS).createSignedUrls(paths, 3600);
    if (error) return {};
    return Object.fromEntries((data ?? []).filter((r) => r.path && r.signedUrl && !r.error).map((r) => [r.path as string, r.signedUrl as string]));
  };
  const withUrl = async (row: PetRow) => toPet(row, row.photo_path ? (await petUrls([row.photo_path]))[row.photo_path] ?? null : null);
  /**
   * The ids of a venue's site visits (0043), asked apart from the services so that a database without them (no
   * services.kind) simply has none; a failure here never keeps the venue's page from showing.
   */
  const siteVisitIds = async (businessId: string): Promise<string[]> => {
    try {
      const r = await db.from('services').select('id').eq('business_id', businessId).eq('kind', 'site_visit');
      return r.error ? [] : ((r.data ?? []) as { id: string }[]).map((x) => x.id);
    } catch {
      return [];
    }
  };

  const userId = async (): Promise<string> => {
    const { data, error } = await db.auth.getSession();
    if (error) {
      const e = authError(error);
      throw e.code === 'network' ? e : new AppError('auth_required'); // a dead stored session is signed out
    }
    if (!data.session) throw new AppError('auth_required');
    return data.session.user.id;
  };

  let sessionToken: string | null = null; // the token registered by this app session, removed on sign-out

  const api: Backend = {
    mode: 'live',
    capabilities: { enText, closeBusiness, reviewReports, businessReports, waiting, staffTitleEn },
    biz: createSupabaseBusinessBackend(db, userId, enText, closeBusiness, staffTitleEn),
    admin: createSupabaseAdminBackend(db, userId, undefined, reviewReports, businessReports),

    getSession: () => guard(async () => {
      const { data, error } = await db.auth.getSession();
      if (error) {
        // A stale or revoked stored session means signed out; only a retryable fetch failure is an error.
        if (authError(error).code === 'network') throw new AppError('network');
        return null;
      }
      return data.session ? toSession(data.session.user) : null;
    }),

    onAuthChange(cb) {
      let last: string | null | undefined;
      // Synchronous on purpose: awaiting a Supabase call inside this callback can deadlock supabase-js.
      const { data } = db.auth.onAuthStateChange((_event, session) => {
        const id = session?.user.id ?? null;
        if (id === last) return;
        last = id;
        try { cb(session ? toSession(session.user) : null); } catch { /* a listener must not break auth */ }
      });
      return () => data.subscription.unsubscribe();
    },

    requestCode: (phone) => guard(async () => {
      const { error } = await db.auth.signInWithOtp({ phone });
      if (error) throw error;
    }, authError),

    verifyCode: (phone, code) => guard(async () => {
      const { data, error } = await db.auth.verifyOtp({ phone, token: code, type: 'sms' });
      if (error) throw error;
      if (!data.user) throw new AppError('unknown');
      return toSession(data.user);
    }, authError),

    signOut: () => guard(async () => {
      // This device stops receiving the signed-out person's notifications.
      if (sessionToken) {
        try { await api.unregisterPushToken(sessionToken); } catch { /* signing out goes ahead */ }
        sessionToken = null;
      }
      const { error } = await db.auth.signOut({ scope: 'local' });
      if (!error) return;
      // auth-js removes the local session before it calls the server, so a failed server call (offline) can leave this
      // device already signed out: that is a success. It is a failure only while a session is still stored.
      const { data, error: readError } = await db.auth.getSession();
      if (!data.session && (!readError || /session.?missing/i.test(`${(readError as { name?: string }).name} ${readError.message}`))) return;
      throw error;
    }),

    getProfile: () => guard(async (): Promise<Profile> => {
      const id = await userId();
      const row = ok(await db.from('profiles').select(PROFILE_COLS).eq('id', id).maybeSingle());
      if (!row) throw new AppError('not_found');
      return toProfile(row as ProfileRow);
    }),

    updateProfile: (patch) => guard(async (): Promise<Profile> => {
      const id = await userId();
      const values = toProfileRow(patch);
      if (Object.keys(values).length === 0) return api.getProfile();
      const row = ok(await db.from('profiles').update(values).eq('id', id).select(PROFILE_COLS).maybeSingle());
      if (!row) throw new AppError('unknown');
      return toProfile(row as ProfileRow);
    }),

    listCities: () => guard(async () => {
      const rows = ok(await db.from('cities').select('id, slug, name_ar, name_en').order('name_en'));
      return rows.map((r) => ({ id: r.id, slug: r.slug, nameAr: r.name_ar, nameEn: r.name_en }));
    }),

    listCategories: () => guard(async () => {
      const rows = ok(await db.from('categories').select('slug, name_ar, name_en').order('sort_order'));
      return rows.map((r) => ({ slug: r.slug, nameAr: r.name_ar, nameEn: r.name_en }));
    }),

    searchBusinesses: (f) => guard(async () => {
      if (f.day !== undefined && !isDay(f.day)) throw new AppError('invalid');
      const district = f.district?.trim() || undefined;
      const args = {
        p_category: f.category, p_city_id: f.cityId, p_person_gender: f.gender, p_female_staff: f.femaleStaff,
        p_max_price: f.maxPrice, p_day: f.day, p_limit: f.limit, p_offset: f.offset, p_query: f.query?.trim() || undefined,
      };
      // The filters of 0045 are sent only when set, so a search without them asks exactly what it asked before.
      const filtered = {
        ...args,
        ...(district !== undefined ? { p_district: district } : {}),
        ...(f.homeVisit ? { p_home_visit: true } : {}),
        ...(f.minRating !== undefined ? { p_min_rating: f.minRating } : {}),
      };
      return (ok(await db.rpc('search_businesses', filtered)) as SearchRow[]).map(toBusinessSummary);
    }),

    searchDistricts: (cityId) => guard(async () =>
      // 0063's district_en is there once the function is live, and absent before it.
      (ok(await db.rpc('search_districts', { p_city_id: cityId })) as { district: string; district_en?: string | null }[])
        .map((r) => ({ district: r.district, districtEn: r.district_en ?? '' }))),

    getBusiness: (id) => guard(async () => {
      type VenueTypeRow = { venue_type: string | null; amenities: unknown };
      const [business, sections, services, staff, staffServices, photos] = await Promise.all([
        db.from('businesses').select(enText ? `${BUSINESS_COLS}, district_en, description_en` : BUSINESS_COLS).eq('id', id).eq('status', 'approved').maybeSingle(),
        db.from('sections').select('id, gender').eq('business_id', id),
        db.from('services').select('id, section_id, name_ar, name_en, duration_min, price, same_gender_staff, home_visit')
          .eq('business_id', id).eq('active', true).order('price'),
        db.from('staff_public').select(staffTitleEn ? 'id, section_id, name, title, title_en, gender, photo_path' : 'id, section_id, name, title, gender, photo_path').eq('business_id', id),
        db.from('staff_services').select('staff_id, service_id, services!inner(business_id)').eq('services.business_id', id),
        db.from('business_photos').select('path, sort_order').eq('business_id', id),
      ]);
      const biz = ok(business as Reply<BusinessParts['business'] | null>);
      if (!biz) throw new AppError('not_found');
      let serviceRows = ok(services as Reply<BusinessParts['services']>);
      // Size prices (0037) for a pet clinic only, so every other business asks exactly what it did before.
      if (isPetClinic({ categorySlug: biz.category_slug }) && serviceRows.length > 0) {
        const sized = okPg<{ id: string; size_prices: unknown }[]>(await db.from('services').select('id, size_prices').eq('business_id', id).eq('active', true));
        const byId = new Map(sized.map((r) => [r.id, r.size_prices]));
        serviceRows = serviceRows.map((s) => ({ ...s, size_prices: byId.get(s.id) ?? null }));
      }
      // A venue's type and amenities (0041) for a venue only, so every other business asks exactly what it did before.
      const venue = isVenue({ categorySlug: biz.category_slug })
        ? okPg<VenueTypeRow | null>(await (db.from('businesses').select('venue_type, amenities').eq('id', id) satisfies Selected<VenueTypeRow>).maybeSingle())
        : null;
      // Its site visits (0043), for a venue only: listed apart, never among its services.
      const visits = venue ? await siteVisitIds(id) : undefined;
      const staffRows = ok(staff) as unknown as BusinessParts['staff'];
      const shifts = staffRows.length === 0 ? [] : ok(await db.from('shifts')
        .select('staff_id, weekday, start_time, end_time, schedule').in('staff_id', staffRows.map((s) => s.id)));
      const detail = toBusinessDetail({
        business: biz,
        sections: ok(sections),
        services: serviceRows,
        staff: staffRows,
        staffServices: ok(staffServices).map((r) => ({ staff_id: r.staff_id, service_id: r.service_id })),
        shifts,
        photos: ok(photos as Reply<{ path: string; sort_order: number }[]>),
        ...(visits ? { siteVisitIds: visits } : null),
      });
      return venue ? { ...detail, venueType: (venue.venue_type ?? null) as NonNullable<typeof detail.venueType> | null, amenities: toAmenities(venue.amenities) } : detail;
    }),

    slotsOnDate: (q) => guard(async () => {
      if (!isDay(q.day)) throw new AppError('invalid');
      // p_at_home only for a home visit, so a visit at the business sends exactly what it always did.
      const rows = ok(await db.rpc('slots_on_date', {
        p_service_id: q.serviceId, p_date: q.day, p_person_gender: q.gender, p_staff_id: q.staffId,
        ...(q.atHome ? { p_at_home: true } : null),
      }) as Reply<{ slot_start: string; slot_end: string; staff_ids: string[] }[]>);
      return rows.map(toSlot);
    }),

    // 0069: refused before the server when the gate says it is not live. day_is_full is open to visitors.
    dayIsFull: (q) => guard(async () => {
      if (!waiting) throw new AppError('unavailable');
      if (!isDay(q.day)) throw new AppError('invalid');
      return ok(await db.rpc('day_is_full', {
        p_service_id: q.serviceId, p_day: q.day, p_person_gender: q.gender, p_staff_id: orNull(q.staffId) /* any team member */, p_at_home: q.atHome ?? false,
      } satisfies Args<'day_is_full'>)) === true;
    }),

    waitForDay: (q) => guard(async () => {
      if (!waiting) throw new AppError('unavailable');
      await userId();
      if (!isDay(q.day)) throw new AppError('invalid');
      return ok(await db.rpc('wait_for_day', {
        p_service_id: q.serviceId, p_day: q.day, p_person_gender: q.gender, p_staff_id: orNull(q.staffId) /* any team member */,
        p_at_home: q.atHome ?? false, p_for_self: q.forSelf,
      } satisfies Args<'wait_for_day'>));
    }),

    stopWaiting: (id) => guard(async () => {
      if (!waiting) throw new AppError('unavailable');
      await userId();
      ok(await db.rpc('stop_waiting', { p_id: id } satisfies Args<'stop_waiting'>));
    }),

    myWaiting: () => guard(async () => {
      if (!waiting) throw new AppError('unavailable');
      await userId();
      // The row type says which columns can be null (the generated types do not, for a function's columns).
      const rows = (ok(await db.rpc('my_waiting')) ?? []) as { id: string; business_id: string; business_name_ar: string; business_name_en: string | null;
        service_id: string; service_name_ar: string; service_name_en: string | null; staff_id: string | null; staff_name: string | null; day: string;
        person_gender: Gender; at_home: boolean; for_self: boolean; told: boolean }[];
      return rows.map((r) => ({ id: r.id, businessId: r.business_id, businessNameAr: r.business_name_ar, businessNameEn: r.business_name_en ?? '',
        serviceId: r.service_id, serviceNameAr: r.service_name_ar, serviceNameEn: r.service_name_en ?? '', staffId: r.staff_id, staffName: r.staff_name,
        day: r.day, gender: r.person_gender, atHome: r.at_home, forSelf: r.for_self, told: r.told }));
    }),

    createBooking: (input) => guard(async () => {
      const args = {
        p_service_id: input.serviceId,
        p_start: input.start,
        p_staff_id: input.staffId,
        p_person_name: input.guest?.name, // omitted for a self booking: the database default (null) uses the profile
        p_person_phone: input.guest?.phone,
        p_person_gender: input.guest?.gender,
        p_notes: input.notes ?? '',
        ...((input.home ? {
          p_at_home: true, p_home_lat: input.home.lat, p_home_lng: input.home.lng, p_home_address: input.home.address.trim(),
        } : null) satisfies Partial<Args<'create_booking'>> | null),
      } satisfies Args<'create_booking'>;
      // p_pet_id (0037) only for a pet, so every other booking sends exactly what it always did.
      const id = ok((input.petId
        ? await db.rpc('create_booking', { ...args, p_pet_id: input.petId } satisfies Args<'create_booking'>)
        : await db.rpc('create_booking', args)) as Reply<unknown>);
      if (typeof id !== 'string') throw new AppError('unknown');
      return id;
    }),

    groupSlots: (q) => guard(async () => {
      if (!isDay(q.day)) throw new AppError('invalid');
      const rows = ok(await db.rpc('group_slots', {
        p_business_id: q.businessId, p_date: q.day, p_arrangement: q.arrangement,
        p_people: q.people.map((p) => ({ service_id: p.serviceId, gender: p.gender })),
      }));
      return rows.map((r) => new Date(r.start_at).toISOString()).sort();
    }),

    createGroupBooking: (input) => guard(async () => {
      const id = ok(await db.rpc('create_group_booking', {
        p_business_id: input.businessId, p_start: input.start, p_arrangement: input.arrangement,
        // The booker's own name and gender come from the profile in the database.
        p_people: input.people.map((p) => ({ service_id: p.serviceId, name: p.name.trim(), gender: p.gender, self: p.self })),
        p_notes: (input.notes ?? '').trim(),
      }));
      if (typeof id !== 'string') throw new AppError('unknown');
      return id;
    }),

    myBookings: (upcoming, offset = 0) => guard(async () => {
      const rows = ok(await db.rpc('my_bookings', { p_upcoming: upcoming, p_limit: MY_BOOKINGS_PAGE, p_offset: offset }));
      const list = (rows as MyBookingRow[]).map(toMyBooking);
      if (list.length === 0) return list;
      // The color is cosmetic: a failed read (or a business the customer can no longer read) gives null, never an error.
      let category = new Map<string, string>();
      try {
        const { data, error } = await db.from('businesses').select('id, category_slug').in('id', [...new Set(list.map((b) => b.businessId))]);
        if (!error && data) category = new Map(data.map((r) => [r.id, r.category_slug]));
      } catch { /* no colors */ }
      return list.map((b) => ({ ...b, categorySlug: category.get(b.businessId) ?? null }));
    }),

    nextFreeSlots: (ids, gender) => guard(async () => {
      if (ids.length === 0) return {};
      const rows = ok(await db.rpc('next_free_slots', { p_business_ids: ids.slice(0, 50), p_person_gender: gender }));
      return Object.fromEntries(rows.map((r) => [r.business_id, new Date(r.slot_start).toISOString()]));
    }),

    photoUrls: (paths) => guard(async () => {
      if (paths.length === 0) return {};
      const { data, error } = await db.storage.from('photos').createSignedUrls(paths, 3600);
      if (error) throw error;
      // A path the caller may not read (a hidden staff photo) comes back with an error and is left out.
      return Object.fromEntries((data ?? []).filter((r) => r.path && r.signedUrl && !r.error).map((r) => [r.path as string, r.signedUrl as string]));
    }),

    cancelBooking: (id) => guard(async () => {
      ok(await db.rpc('set_booking_status', { p_booking_id: id, p_status: 'cancelled_by_customer' }));
    }),

    registerPushToken: (token, platform) => guard(async () => {
      await userId();
      if (!PUSH_TOKEN.test(token ?? '') || (platform !== 'ios' && platform !== 'android')) throw new AppError('invalid');
      ok(await db.rpc('register_push_token', { p_token: token, p_platform: platform }));
      sessionToken = token;
    }),

    businessReviews: (businessId, offset = 0) => guard(async () => {
      const rows = ok(await db.rpc('business_reviews', { p_business_id: businessId, p_limit: 20, p_offset: offset })) as ReviewRow[];
      return rows.map(toReview);
    }),

    reviewSummaries: (ids) => guard(async () => {
      if (ids.length === 0) return {};
      const rows = ok(await db.rpc('review_summaries', { p_business_ids: ids.slice(0, 50) })) as { business_id: string; average: number | string; reviews: number }[];
      return Object.fromEntries(rows.map((r) => [r.business_id, { average: Number(r.average), reviews: r.reviews }]));
    }),

    reviewableBookings: () => guard(async () => {
      await userId();
      return (ok(await db.rpc('my_reviewable_bookings')) as string[]) ?? [];
    }),

    submitReview: (bookingId, rating, body) => guard(async () => {
      await userId();
      ok(await db.rpc('submit_review', { p_booking_id: bookingId, p_rating: rating, p_body: body }));
    }),

    // 0067: refused before the server when the gate says it is not live.
    reportReview: (reviewId, reason) => guard(async () => {
      if (!reviewReports) throw new AppError('unavailable');
      await userId();
      ok(await db.rpc('report_review', { p_review_id: reviewId, p_reason: reason } satisfies Args<'report_review'>));
    }),

    // 0068: refused before the server when the gate says it is not live.
    reportBusiness: (businessId, reason) => guard(async () => {
      if (!businessReports) throw new AppError('unavailable');
      await userId();
      ok(await db.rpc('report_business', { p_business_id: businessId, p_reason: reason } satisfies Args<'report_business'>));
    }),

    myReview: (bookingId) => guard(async () => {
      if (!reviewReports) throw new AppError('unavailable');
      await userId();
      // The row type says which columns can be null (reply, replied_at); the generated types do not, for a function's columns.
      const rows = (ok(await db.rpc('my_review', { p_booking_id: bookingId } satisfies Args<'my_review'>)) as MyReviewRow[] | null) ?? [];
      return rows[0] ? toMyReview(rows[0]) : null;
    }),

    deleteMyReview: (reviewId) => guard(async () => {
      if (!reviewReports) throw new AppError('unavailable');
      await userId();
      ok(await db.rpc('delete_my_review', { p_review_id: reviewId } satisfies Args<'delete_my_review'>));
    }),

    myPackages: () => guard(async () => {
      await userId();
      const rows = ok(await db.rpc('my_packages')) as { package_id: string; business_id: string; business_name_ar: string;
        business_name_en: string; service_name_ar: string; service_name_en: string; sessions_total: number; sessions_left: number; expires_on: string | null }[];
      return rows.map((r) => ({ id: r.package_id, businessId: r.business_id, businessNameAr: r.business_name_ar, businessNameEn: r.business_name_en,
        serviceNameAr: r.service_name_ar, serviceNameEn: r.service_name_en ?? '', sessionsTotal: r.sessions_total, sessionsLeft: r.sessions_left, expiresOn: r.expires_on }));
    }),

    deleteAccount: () => guard(async () => {
      await userId();
      ok(await db.rpc('delete_my_account'));
      // The account is gone (its device tokens with it); only the local session is left to clear.
      sessionToken = null;
      // The account is already deleted: a failed local sign-out must not report the deletion as failed.
      try { await db.auth.signOut({ scope: 'local' }); } catch { /* the stale session is useless now */ }
    }),

    listPets: () => guard(async () => {
      await userId();
      const rows = okPg<PetRow[]>(await db.from(PETS).select(PET_COLS).order('created_at' satisfies Col<'pets'>).order('id' satisfies Col<'pets'>));
      const urls = await petUrls(rows.flatMap((r) => (r.photo_path ? [r.photo_path] : [])));
      return rows.map((r) => toPet(r, r.photo_path ? urls[r.photo_path] ?? null : null));
    }, pgError),

    savePet: (input) => guard(async () => {
      await userId();
      const problem = petProblem(input, riyadhDay(new Date()));
      if (problem) throw new AppError(problem);
      const p = cleanPet(input);
      const values = {
        name: p.name, species: p.species, breed: p.breed || null, birth_date: p.birthDate, sex: p.sex, weight_kg: p.weightKg, size: p.size,
      } satisfies TablesInsert<'pets'>;
      const row = input.id
        ? one(okPg<PetRow[]>(await db.from(PETS).update(values).eq('id', input.id).select<typeof PET_COLS>(PET_COLS)))
        : okPg<PetRow>(await (db.from(PETS).insert(values).select<typeof PET_COLS>(PET_COLS) satisfies Selected<PetRow>).single());
      return withUrl(row);
    }, pgError),

    deletePet: (id) => guard(async () => {
      await userId();
      const row = one(okPg<{ photo_path: string | null }[]>(await db.from(PETS).delete().eq('id', id).select<'photo_path'>('photo_path')));
      // Best effort: the row is what the app shows, and a file left behind is queued for clean-up by the database.
      if (row.photo_path) { try { await db.storage.from(PETS).remove([row.photo_path]); } catch { /* queued */ } }
    }, pgError),

    // The photo lives at <owner>/<pet>.jpg, written once the pet exists (the storage policy checks the pet is theirs).
    uploadPetPhoto: (petId, localUri) => guard(async () => {
      const path = `${await userId()}/${petId}.jpg`;
      if (localUri) {
        const body = await (await fetch(localUri)).arrayBuffer();
        const { error } = await db.storage.from(PETS).upload(path, body, { contentType: 'image/jpeg', upsert: true });
        if (error) throw error;
        one(okPg<{ id: string }[]>(await db.from(PETS).update({ photo_path: path } satisfies TablesUpdate<'pets'>).eq('id', petId).select<'id'>('id')));
      } else {
        one(okPg<{ id: string }[]>(await db.from(PETS).update({ photo_path: null } satisfies TablesUpdate<'pets'>).eq('id', petId).select<'id'>('id')));
        try { await db.storage.from(PETS).remove([path]); } catch { /* best effort */ }
      }
    }, pgError),

    // Pet records (0039), checked here first, as the database does.
    petRecords: (petId) => guard(async () => {
      await userId();
      return okPg<PetRecordRow[]>(await db.rpc('my_pet_records', { p_pet_id: petId } satisfies Args<'my_pet_records'>)).map(toPetRecord);
    }, pgError),

    savePetRecord: (petId, input) => guard(async () => {
      await userId();
      const problem = recordProblem(input, riyadhDay(new Date()));
      if (problem) throw new AppError(problem);
      const r = cleanRecord(input);
      return okPg<string>(await db.rpc('save_pet_record', {
        p_pet_id: petId, p_kind: r.kind, p_name: r.name, p_given_on: r.givenOn, p_next_due: orNull(r.nextDue), p_note: r.note, p_id: orNull(input.id),
      } satisfies Args<'save_pet_record'>));
    }, pgError),

    deletePetRecord: (id) => guard(async () => {
      await userId();
      okPg(await db.rpc('delete_pet_record', { p_id: id } satisfies Args<'delete_pet_record'>));
    }, pgError),

    // Venues (0041). Only a venue's page and the venue flow call these, so nothing else depends on 0041.
    getVenue: (businessId) => guard(async () => {
      const [sections, sessions, prices, addons, terms] = await Promise.all([
        db.from('sections').select(VENUE_SECTION_COLS).eq('business_id', businessId),
        db.from('venue_sessions').select(VENUE_SESSION_COLS).eq('business_id', businessId).eq('active', true),
        db.from('venue_prices').select(VENUE_PRICE_COLS).eq('business_id', businessId),
        db.from('venue_addons').select(VENUE_ADDON_COLS).eq('business_id', businessId).eq('active', true)
          .order('name_ar' satisfies Col<'venue_addons'>).order('id' satisfies Col<'venue_addons'>),
        db.from('venue_terms').select(VENUE_TERMS_COLS).eq('business_id', businessId).order('version' satisfies Col<'venue_terms'>, { ascending: false }).limit(1),
      ]);
      const sectionRows = sortSections(okPg<VenueSectionRow[]>(sections).map(toVenueSection));
      const current = okPg<VenueTermsRow[]>(terms)[0];
      return {
        sections: sectionRows,
        sessions: toVenueSessions(okPg<VenueSessionRow[]>(sessions), okPg<VenuePriceRow[]>(prices), sectionRows),
        addons: okPg<VenueAddonRow[]>(addons).map(toVenueAddon),
        terms: current ? toVenueTerms(current) : null,
      };
    }, pgError),

    venueAvailability: (businessId, day) => guard(async () => {
      if (!isVenueDay(day)) throw new AppError('invalid');
      return okPg<VenueAvailabilityDbRow[]>(await db.rpc('venue_availability', { p_business_id: businessId, p_date: day } satisfies Args<'venue_availability'>))
        .map(toVenueAvailability);
    }, pgError),

    createVenueBooking: (input) => guard(async () => {
      await userId();
      const id = okPg<unknown>(await db.rpc('create_venue_booking', {
        p_business_id: input.businessId, p_date: input.day, p_session_id: input.sessionId, p_section_ids: input.sectionIds, p_guests: input.guests,
        p_addons: input.addonIds, p_terms_id: orNull(input.termsId) /* null when the venue has no terms */, p_notes: (input.notes ?? '').trim(),
        p_expected_total: input.expectedTotal,
      } satisfies Args<'create_venue_booking'>));
      if (typeof id !== 'string') throw new AppError('unknown');
      return id;
    }, pgError),

    myVenueBookings: (upcoming, offset = 0) => guard(async () => {
      await userId();
      return okPg<MyVenueBookingRow[]>(await db.rpc('my_venue_bookings', {
        p_upcoming: upcoming, p_limit: MY_BOOKINGS_PAGE, p_offset: offset,
      } satisfies Args<'my_venue_bookings'>)).map(toVenueBooking);
    }, pgError),

    cancelVenueBooking: (id) => guard(async () => {
      await userId();
      okPg(await db.rpc('set_venue_booking_status', { p_id: id, p_status: 'cancelled_by_customer' } satisfies Args<'set_venue_booking_status'>));
    }, pgError),

    // A version by its id: the RLS policy lets anyone read it while the venue is visible (0041); otherwise no row.
    venueTerms: (id) => guard(async () => {
      const row = okPg<VenueTermsRow | null>(await (db.from('venue_terms').select(VENUE_TERMS_COLS).eq('id', id) satisfies Selected<VenueTermsRow>).maybeSingle());
      return row ? toVenueTerms(row) : null;
    }, pgError),

    // Works signed out too: a session that expired before sign-out still lets the device remove its token.
    unregisterPushToken: (token) => guard(async () => {
      ok(await db.rpc('unregister_push_token', { p_token: token }));
    }),
  };
  return api;
}
