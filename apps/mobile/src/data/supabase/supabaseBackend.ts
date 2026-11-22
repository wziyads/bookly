import type { SupabaseClient } from '@supabase/supabase-js';

import { AppError, toAppError } from '@/lib/errors';

import { PUSH_TOKEN, type Backend } from '../backend';
import type { Profile, Session } from '../types';
import { createSupabaseBusinessBackend } from './biz';
import { createSupabaseAdminBackend } from './admin';
import { toReview, type ReviewRow } from './reviewRows';
import { createSupabaseClient, type Client } from './client';
import { readGroupBookings } from './groupColumn';
import {
  authError, toBusinessDetail, toBusinessSummary, toMyBooking, toProfile, toProfileRow, toSlot,
  type BusinessParts, type MyBookingRow, type ProfileRow, type SearchRow,
} from './mappers';

const PROFILE_COLS = 'id, full_name, phone, gender, locale, hijri_first, consented_at, is_admin';
const BUSINESS_COLS = 'id, name_ar, name_en, category_slug, city_id, district, serves, description, address, phone, lat, lng, closes_for_prayer, prayer_minutes, max_days_ahead, cancel_free_hours, home_visits, home_fee';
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

/** `client` is for tests only: it replaces the real client. */
export function createSupabaseBackend(url: string, key: string, client?: Client): Backend {
  const db = client ?? createSupabaseClient(url, key);
  // For functions and columns newer than the generated database types (0034's group bookings).
  const raw = db as unknown as SupabaseClient;

  const userId = async (): Promise<string> => {
    const { data, error } = await db.auth.getSession();
    if (error) throw authError(error);
    if (!data.session) throw new AppError('auth_required');
    return data.session.user.id;
  };

  let sessionToken: string | null = null; // the token registered by this app session, removed on sign-out

  const api: Backend = {
    mode: 'live',
    biz: createSupabaseBusinessBackend(db, userId),
    admin: createSupabaseAdminBackend(db, userId),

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
      if (error) throw error;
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
      const rows = ok(await db.rpc('search_businesses', {
        p_category: f.category, p_city_id: f.cityId, p_person_gender: f.gender, p_female_staff: f.femaleStaff,
        p_max_price: f.maxPrice, p_day: f.day, p_limit: f.limit, p_offset: f.offset, p_query: f.query?.trim() || undefined,
      }));
      return (rows as SearchRow[]).map(toBusinessSummary);
    }),

    getBusiness: (id) => guard(async () => {
      const [business, sections, services, staff, staffServices, photos, groups] = await Promise.all([
        db.from('businesses').select(BUSINESS_COLS).eq('id', id).eq('status', 'approved').maybeSingle(),
        db.from('sections').select('id, gender').eq('business_id', id),
        db.from('services').select('id, section_id, name_ar, name_en, duration_min, price, same_gender_staff, home_visit')
          .eq('business_id', id).eq('active', true).order('price'),
        db.from('staff_public').select('id, section_id, name, title, gender, photo_path').eq('business_id', id),
        db.from('staff_services').select('staff_id, service_id, services!inner(business_id)').eq('services.business_id', id),
        db.from('business_photos').select('path, sort_order').eq('business_id', id),
        readGroupBookings(raw, id),
      ]);
      const biz = ok(business as Reply<BusinessParts['business'] | null>);
      if (!biz) throw new AppError('not_found');
      const groupBookings = ok(groups as Reply<boolean>);
      const staffRows = ok(staff) as unknown as BusinessParts['staff'];
      const shifts = staffRows.length === 0 ? [] : ok(await db.from('shifts')
        .select('staff_id, weekday, start_time, end_time, schedule').in('staff_id', staffRows.map((s) => s.id)));
      return toBusinessDetail({
        business: { ...biz, group_bookings: groupBookings },
        sections: ok(sections),
        services: ok(services as Reply<BusinessParts['services']>),
        staff: staffRows,
        staffServices: ok(staffServices).map((r) => ({ staff_id: r.staff_id, service_id: r.service_id })),
        shifts,
        photos: ok(photos as Reply<{ path: string; sort_order: number }[]>),
      });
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

    createBooking: (input) => guard(async () => {
      const id = ok(await db.rpc('create_booking', {
        p_service_id: input.serviceId,
        p_start: input.start,
        p_staff_id: input.staffId,
        p_person_name: input.guest?.name, // omitted for a self booking: the database default (null) uses the profile
        p_person_phone: input.guest?.phone,
        p_person_gender: input.guest?.gender,
        p_notes: input.notes ?? '',
        ...(input.home ? {
          p_at_home: true, p_home_lat: input.home.lat, p_home_lng: input.home.lng, p_home_address: input.home.address.trim(),
        } : null),
      }) as Reply<unknown>);
      if (typeof id !== 'string') throw new AppError('unknown');
      return id;
    }),

    groupSlots: (q) => guard(async () => {
      if (!isDay(q.day)) throw new AppError('invalid');
      const rows = ok(await raw.rpc('group_slots', {
        p_business_id: q.businessId, p_date: q.day, p_arrangement: q.arrangement,
        p_people: q.people.map((p) => ({ service_id: p.serviceId, gender: p.gender })),
      }) as Reply<{ start_at: string }[]>);
      return rows.map((r) => new Date(r.start_at).toISOString()).sort();
    }),

    createGroupBooking: (input) => guard(async () => {
      const id = ok(await raw.rpc('create_group_booking', {
        p_business_id: input.businessId, p_start: input.start, p_arrangement: input.arrangement,
        // The booker's own name and gender come from the profile in the database.
        p_people: input.people.map((p) => ({ service_id: p.serviceId, name: p.name.trim(), gender: p.gender, self: p.self })),
        p_notes: (input.notes ?? '').trim(),
      }) as Reply<unknown>);
      if (typeof id !== 'string') throw new AppError('unknown');
      return id;
    }),

    myBookings: (upcoming) => guard(async () => {
      const rows = ok(await db.rpc('my_bookings', { p_upcoming: upcoming }));
      return (rows as MyBookingRow[]).map(toMyBooking);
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

    // Works signed out too: a session that expired before sign-out still lets the device remove its token.
    unregisterPushToken: (token) => guard(async () => {
      ok(await db.rpc('unregister_push_token', { p_token: token }));
    }),
  };
  return api;
}
