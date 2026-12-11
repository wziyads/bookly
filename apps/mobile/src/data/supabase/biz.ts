import type { SupabaseClient } from '@supabase/supabase-js';

import { riyadhDay } from '@/lib/dates';
import { AppError } from '@/lib/errors';

import type { BusinessBackend } from '../bizBackend';
import { cleanLicence, NO_SITE_VISITS } from '../bizTypes';
import { cleanRecord, recordProblem } from '../pets';
import { PET_CLINIC, VENUE, type VenueType } from '../types';
import { toPetRecord, type PetRecordRow } from './mappers';
import { toOwnerReview, type ReviewRow } from './reviewRows';
import type { Client } from './client';
import {
  sortSections, toAmenities, toBizVenueBooking, toVenueAddon, toVenueOverride, toVenueSection, toVenueSessions, toVenueTerms, VENUE_ADDON_COLS,
  VENUE_OVERRIDE_COLS, VENUE_PRICE_COLS, VENUE_SECTION_COLS, VENUE_SESSION_COLS, VENUE_TERMS_COLS,
  type BizVenueBookingRow, type VenueAddonRow, type VenueOverrideRow, type VenuePriceRow, type VenueSectionRow, type VenueSessionRow,
  type VenueTermsRow,
} from './venueRows';
import {
  pgError, SERVICE_COLS, settingsCols, staffCols, toBizBooking, toBizClient, toBizRoom, toBizService, toBizStaff, toInvite,
  toMyBusiness, toOverride, toServiceRow, toSettings, toSettingsRow, toShiftRow, toTimeOff,
  type BizBookingRow, type ClientRow, type InviteRow, type MyBusinessRow, type ServiceRow, type SettingsRow, type StaffRow,
} from './bizMappers';

interface Reply { data: unknown; error: unknown; status?: number }

/** Postgres's "no such column": what a database before 0043 answers when asked for services.kind. */
const UNDEFINED_COLUMN = '42703';

/** A unique file name; Hermes has no crypto.randomUUID. */
const fileName = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.jpg`;

/** Unwraps a PostgREST reply; any failure becomes an AppError (401 means no session). */
function ok<T>(r: Reply): T {
  if (r.error) {
    if (r.status === 401) throw new AppError('auth_required');
    throw pgError(r.error);
  }
  return r.data as T;
}
/** An update or delete that matched no row: the row is gone or not the caller's. */
function one<T>(rows: T[]): T {
  if (rows.length === 0) throw new AppError('not_found');
  return rows[0];
}

/**
 * The live business backend. It uses the untyped client: rows are described by the interfaces in bizMappers
 * (checked by bizMappers.test.ts) rather than by generated types. `enText`: the database has a business's district and
 * description in English (0063). `closing`: it has close_business and closing_summary (0066); without them those two methods
 * refuse (`unavailable`) and never reach the server.
 */
export function createSupabaseBusinessBackend(client: Client, userId: () => Promise<string>, enText = false, closing = false, staffTitleEn = false): BusinessBackend {
  const db = client as unknown as SupabaseClient;
  const rpc = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => {
    await userId(); // signed out → auth_required, before the server answers with a permission error
    return ok<T>(await db.rpc(fn, args));
  };
  const sectionGender = async (sectionId: string): Promise<string> => {
    const row = ok<{ gender: string } | null>(await db.from('sections').select('gender').eq('id', sectionId).maybeSingle());
    if (!row) throw new AppError('invalid');
    return row.gender;
  };
  // The links are saved by one call that is all or nothing (0056); a failure leaves the old links.
  const replaceLinks = (fn: 'set_service_staff' | 'set_staff_services', args: Record<string, unknown>) => rpc<null>(fn, args);
  // Pet clinic columns (0037) are read for pet clinics only, so every other business asks exactly what it did before.
  const categories = new Map<string, string>();
  const categoryOf = async (businessId: string): Promise<string> => {
    const known = categories.get(businessId);
    if (known !== undefined) return known;
    const row = ok<{ category_slug: string } | null>(await db.from('businesses').select('category_slug').eq('id', businessId).maybeSingle());
    if (row) categories.set(businessId, row.category_slug);
    return row?.category_slug ?? '';
  };
  /** The services' rows with their size prices when the business is a pet clinic. */
  const withSizePrices = async (businessId: string, rows: ServiceRow[]): Promise<ServiceRow[]> => {
    if (rows.length === 0 || (await categoryOf(businessId)) !== PET_CLINIC) return rows;
    const sized = ok<{ id: string; size_prices: unknown }[]>(await db.from('services').select('id, size_prices').eq('business_id', businessId));
    const byId = new Map(sized.map((r) => [r.id, r.size_prices]));
    return rows.map((r) => ({ ...r, size_prices: byId.get(r.id) ?? null }));
  };
  /**
   * A venue's site visit ids (0043), asked apart from its services; null on a database without site visits (no
   * services.kind before 0043). Any other failure is an error.
   */
  const siteVisitIds = async (businessId: string): Promise<Set<string> | null> => {
    const r = await db.from('services').select('id').eq('business_id', businessId).eq('kind', 'site_visit');
    if (r.error) {
      if ((r.error as { code?: unknown }).code === UNDEFINED_COLUMN) return null;
      throw pgError(r.error);
    }
    return new Set(((r.data ?? []) as { id: string }[]).map((x) => x.id));
  };
  const getService = async (businessId: string, id: string) =>
    toBizService((await withSizePrices(businessId, [one(ok<ServiceRow[]>(await db.from('services').select(SERVICE_COLS).eq('id', id)))]))[0]);
  /** Uploads a local JPEG to the private photos bucket. */
  const upload = async (path: string, localUri: string) => {
    const body = await (await fetch(localUri)).arrayBuffer();
    const { error } = await db.storage.from('photos').upload(path, body, { contentType: 'image/jpeg', upsert: false });
    if (error) throw error;
  };
  const getStaff = async (id: string) => toBizStaff(one(ok<StaffRow[]>(await db.from('staff').select(staffCols(staffTitleEn)).eq('id', id))));

  const api: BusinessBackend = {
    // Venues (0041): only a venue's screens call these, so no other business depends on 0041.
    async venueConfig(businessId) {
      await userId();
      // A business that is not a venue has nothing of 0041 to read.
      if ((await categoryOf(businessId)) !== VENUE) {
        const sections = ok<{ id: string; gender: string }[]>(await db.from('sections').select('id, gender').eq('business_id', businessId));
        return { venueType: null, amenities: [], sections: sortSections(sections.map((r) => toVenueSection({ ...r, capacity: null }))), sessions: [],
          overrides: [], addons: [], terms: null };
      }
      const [biz, sections, sessions, prices, overrides, addons, terms] = await Promise.all([
        db.from('businesses').select('venue_type, amenities').eq('id', businessId).maybeSingle(),
        db.from('sections').select(VENUE_SECTION_COLS).eq('business_id', businessId),
        db.from('venue_sessions').select(VENUE_SESSION_COLS).eq('business_id', businessId),
        db.from('venue_prices').select(VENUE_PRICE_COLS).eq('business_id', businessId),
        db.from('venue_price_overrides').select(VENUE_OVERRIDE_COLS).eq('business_id', businessId).order('starts_on').order('id'),
        db.from('venue_addons').select(VENUE_ADDON_COLS).eq('business_id', businessId).order('name_ar').order('id'),
        db.from('venue_terms').select(VENUE_TERMS_COLS).eq('business_id', businessId).order('version', { ascending: false }).limit(1),
      ]);
      const row = ok<{ venue_type: string | null; amenities: unknown } | null>(biz);
      const sectionRows = sortSections(ok<VenueSectionRow[]>(sections).map(toVenueSection));
      const current = ok<VenueTermsRow[]>(terms)[0];
      return {
        venueType: (row?.venue_type ?? null) as VenueType | null, amenities: toAmenities(row?.amenities), sections: sectionRows,
        sessions: toVenueSessions(ok<VenueSessionRow[]>(sessions), ok<VenuePriceRow[]>(prices), sectionRows),
        overrides: ok<VenueOverrideRow[]>(overrides).map(toVenueOverride), addons: ok<VenueAddonRow[]>(addons).map(toVenueAddon),
        terms: current ? toVenueTerms(current) : null,
      };
    },

    // The type and amenities go through the business's own row (the owner may update it; 0041's trigger checks them).
    async saveVenueDetails(businessId, details) {
      await userId();
      one(ok<{ id: string }[]>(await db.from('businesses').update({ venue_type: details.venueType, amenities: details.amenities })
        .eq('id', businessId).select('id')));
    },

    async saveVenueCapacity(sectionId, capacity) {
      await rpc('save_venue_section', { p_section_id: sectionId, p_capacity: capacity });
    },

    async saveVenueSession(businessId, input) {
      return rpc<string>('save_venue_session', {
        p_business_id: businessId, p_name_ar: input.nameAr, p_name_en: input.nameEn ?? '', p_start_time: input.start, p_end_time: input.end,
        p_active: input.active ?? true, p_id: input.id ?? null,
      });
    },

    async saveVenuePrices(sessionId, sectionId, weekday, weekend) {
      await rpc('save_venue_prices', { p_session_id: sessionId, p_section_id: sectionId, p_weekday_price: weekday, p_weekend_price: weekend });
    },

    async saveVenueOverride(businessId, input) {
      return rpc<string>('save_venue_override', {
        p_business_id: businessId, p_starts_on: input.startsOn, p_ends_on: input.endsOn, p_session_id: input.sessionId, p_section_id: input.sectionId,
        p_closed: input.closed, p_price: input.closed ? null : input.price, p_label: input.label ?? '', p_id: input.id ?? null,
      });
    },

    async deleteVenueOverride(id) {
      await rpc('delete_venue_override', { p_id: id });
    },

    async saveVenueAddon(businessId, input) {
      return rpc<string>('save_venue_addon', {
        p_business_id: businessId, p_name_ar: input.nameAr, p_name_en: input.nameEn ?? '', p_price: input.price, p_per_guest: input.perGuest,
        p_active: input.active ?? true, p_id: input.id ?? null,
      });
    },

    async publishVenueTerms(businessId, body) {
      return rpc<string>('publish_venue_terms', { p_business_id: businessId, p_body: body });
    },

    async venueBookings(businessId, from, to, includeCancelled = false) {
      return (await rpc<BizVenueBookingRow[]>('business_venue_bookings', {
        p_business_id: businessId, p_from: from, p_to: to, p_include_cancelled: includeCancelled,
      })).map(toBizVenueBooking);
    },

    async setVenueBookingStatus(id, status) {
      await rpc('set_venue_booking_status', { p_id: id, p_status: status });
    },

    // Site visits (0043): only a venue's screens call these; a business that is not a venue, or a database without them,
    // has nothing to set.
    async siteVisits(businessId) {
      await userId();
      if ((await categoryOf(businessId)) !== VENUE) return { ...NO_SITE_VISITS };
      const r = await db.from('services').select('id, section_id, duration_min, active, staff_services(staff_id)')
        .eq('business_id', businessId).eq('kind', 'site_visit');
      if (r.error) {
        if ((r.error as { code?: unknown }).code === UNDEFINED_COLUMN) return { ...NO_SITE_VISITS };
        throw pgError(r.error);
      }
      const rows = (r.data ?? []) as { id: string; section_id: string; duration_min: number; active: boolean; staff_services: { staff_id: string }[] | null }[];
      const live = rows.find((x) => x.active) ?? rows[0];
      return {
        supported: true, on: rows.some((x) => x.active), minutes: live?.duration_min ?? NO_SITE_VISITS.minutes,
        staffIds: [...new Set(rows.flatMap((x) => (x.staff_services ?? []).map((s) => s.staff_id)))].sort(),
      };
    },

    async setSiteVisits(businessId, input) {
      await rpc('set_site_visits', { p_business_id: businessId, p_on: input.on, p_minutes: input.minutes, p_staff_ids: input.staffIds });
    },

    async myBusinesses() {
      const rows = await rpc<MyBusinessRow[]>('my_businesses', {});
      // Each one's category, from businesses (its owner and active staff read it; my_businesses does not return it), so
      // business mode knows a venue without waiting on the settings. When it cannot be read the category is unknown
      // (null) and the list still comes.
      const categories = new Map<string, string>();
      if (rows.length) {
        try {
          const r = await db.from('businesses').select('id, category_slug').in('id', rows.map((x) => x.business_id));
          if (!r.error) for (const c of (r.data ?? []) as { id: string; category_slug: string }[]) categories.set(c.id, c.category_slug);
        } catch { /* left unknown */ }
      }
      return rows.map((x) => toMyBusiness(x, categories.get(x.business_id) ?? null));
    },

    async registerBusiness(input) {
      const uid = await userId();
      const nameAr = (input.nameAr ?? '').trim();
      if (!nameAr) throw new AppError('name_required');
      if (nameAr.length > 80 || (input.nameEn ?? '').trim().length > 80) throw new AppError('too_long');
      const row = ok<{ id: string }>(await db.from('businesses').insert({
        owner_id: uid, category_slug: input.categorySlug, name_ar: nameAr, name_en: (input.nameEn ?? '').trim(),
        city_id: input.cityId, cr_number: input.crNumber, serves: input.serves, district: (input.district ?? '').trim(),
        address: (input.address ?? '').trim(), phone: (input.phone ?? '').trim() || null,
        // A pet clinic's licence (0037): sent for pet clinics only, so other sign-ups send what they always did.
        ...(input.categorySlug === PET_CLINIC ? { vet_licence: cleanLicence(input.vetLicence) } : null),
      }).select('id').single());
      return row.id;
    },

    async getSettings(id) {
      await userId();
      const [biz, sections] = await Promise.all([
        db.from('businesses').select(settingsCols(enText)).eq('id', id).maybeSingle(),
        db.from('sections').select('id, gender').eq('business_id', id).order('gender', { ascending: false }),
      ]);
      const row = ok<SettingsRow | null>(biz);
      if (!row) throw new AppError('not_found');
      categories.set(id, row.category_slug);
      const licence = row.category_slug === PET_CLINIC
        ? ok<{ vet_licence: string | null } | null>(await db.from('businesses').select('vet_licence').eq('id', id).maybeSingle())?.vet_licence ?? null
        : null;
      return toSettings(row, ok<{ id: string; gender: string }[]>(sections), licence);
    },

    async updateSettings(id, patch) {
      await userId();
      const values = toSettingsRow(patch, enText);
      if (Object.keys(values).length) one(ok<{ id: string }[]>(await db.from('businesses').update(values).eq('id', id).select('id')));
      return api.getSettings(id);
    },

    async resubmit(id) {
      await rpc('resubmit_business', { p_business_id: id });
    },

    async closingSummary(id) {
      if (!closing) throw new AppError('unavailable');
      const rows = await rpc<{ upcoming: number; packages: number }[]>('closing_summary', { p_business_id: id });
      const r = rows[0];
      return { upcoming: r?.upcoming ?? 0, packages: r?.packages ?? 0 };
    },

    async closeBusiness(id) {
      if (!closing) throw new AppError('unavailable');
      return Number(await rpc<number>('close_business', { p_business_id: id }));
    },

    async listServices(id) {
      await userId();
      const rows = (await withSizePrices(id, ok<ServiceRow[]>(await db.from('services').select(SERVICE_COLS).eq('business_id', id).order('name_ar'))))
        .map(toBizService);
      // A venue's site visits (0043) are never listed: no editor, walk-in or staff screen offers one. When they cannot be
      // read the list still comes (a plain write to a visit is refused or left undone by the database anyway).
      if ((await categoryOf(id)) !== VENUE) return rows;
      const visits = await siteVisitIds(id).catch(() => null);
      return visits ? rows.filter((s) => !visits.has(s.id)) : rows;
    },

    async saveService(businessId, input) {
      await userId();
      const values: Record<string, unknown> = toServiceRow(input);
      // No size prices to clear outside a pet clinic: the column (0037) is only ever sent for a pet clinic, or to set some.
      if (input.sizePrices === null && (await categoryOf(businessId)) !== PET_CLINIC) delete values.size_prices;
      let id = input.id;
      if (id) {
        one(ok<{ id: string }[]>(await db.from('services').update(values).eq('id', id).eq('business_id', businessId).select('id')));
      } else {
        id = ok<{ id: string }>(await db.from('services')
          .insert({ ...values, business_id: businessId, section_id: input.sectionId }).select('id').single()).id;
      }
      try {
        await replaceLinks('set_service_staff', { p_service_id: id, p_staff_ids: [...new Set(input.staffIds)] });
      } catch (e) {
        // A service just inserted is removed (best effort), so that saving again does not make a duplicate.
        if (!input.id) await db.from('services').delete().eq('id', id).then(() => undefined, () => undefined);
        throw e;
      }
      return getService(businessId, id);
    },

    async setServiceActive(serviceId, active) {
      await userId();
      one(ok<{ id: string }[]>(await db.from('services').update({ active }).eq('id', serviceId).select('id')));
    },

    async deleteService(serviceId) {
      await userId();
      one(ok<{ id: string }[]>(await db.from('services').delete().eq('id', serviceId).select('id')));
    },

    async listStaff(id) {
      await userId();
      return ok<StaffRow[]>(await db.from('staff').select(staffCols(staffTitleEn)).eq('business_id', id).order('name')).map(toBizStaff);
    },

    async saveStaff(businessId, input) {
      await userId();
      const values = { name: (input.name ?? '').trim(), title: (input.title ?? '').trim(), phone: (input.phone ?? '').trim() || null, show_photo: input.showPhoto,
        // 0071: written only when the database has it, and only when given (left out keeps what is saved).
        ...(staffTitleEn && input.titleEn !== undefined ? { title_en: input.titleEn.trim() } : null) };
      if (!values.name) throw new AppError('name_required');
      if (values.name.length > 80) throw new AppError('too_long');
      // A pet clinic keeps the gender it gives a staff member (0037); elsewhere it is the section's, as before.
      const clinicGender = input.gender !== undefined && (await categoryOf(businessId)) === PET_CLINIC ? input.gender : null;
      let id = input.id;
      if (id) {
        one(ok<{ id: string }[]>(await db.from('staff').update(clinicGender ? { ...values, gender: clinicGender } : values)
          .eq('id', id).eq('business_id', businessId).select('id')));
      } else {
        const gender = clinicGender ?? await sectionGender(input.sectionId);
        id = ok<{ id: string }>(await db.from('staff')
          .insert({ ...values, business_id: businessId, section_id: input.sectionId, gender }).select('id').single()).id;
      }
      try {
        await replaceLinks('set_staff_services', { p_staff_id: id, p_service_ids: [...new Set(input.serviceIds)] });
      } catch (e) {
        if (!input.id) await db.from('staff').delete().eq('id', id).then(() => undefined, () => undefined);
        throw e;
      }
      return getStaff(id);
    },

    async setStaffActive(staffId, active) {
      await userId();
      one(ok<{ id: string }[]>(await db.from('staff').update({ active }).eq('id', staffId).select('id')));
    },

    async deleteStaff(staffId) {
      await userId();
      one(ok<{ id: string }[]>(await db.from('staff').delete().eq('id', staffId).select('id')));
    },

    async listRooms(id) {
      await userId();
      return ok<{ id: string; section_id: string; name: string; active: boolean }[]>(
        await db.from('rooms').select('id, section_id, name, active').eq('business_id', id).order('name')).map(toBizRoom);
    },

    async saveRoom(businessId, input) {
      await userId();
      const name = (input.name ?? '').trim();
      if (!name) throw new AppError('name_required');
      if (name.length > 80) throw new AppError('too_long');
      const rows = input.id
        ? ok<{ id: string; section_id: string; name: string; active: boolean }[]>(await db.from('rooms').update({ name })
          .eq('id', input.id).eq('business_id', businessId).select('id, section_id, name, active'))
        : [ok<{ id: string; section_id: string; name: string; active: boolean }>(await db.from('rooms')
          .insert({ name, business_id: businessId, section_id: input.sectionId }).select('id, section_id, name, active').single())];
      return toBizRoom(one(rows));
    },

    async setRoomActive(roomId, active) {
      await userId();
      one(ok<{ id: string }[]>(await db.from('rooms').update({ active }).eq('id', roomId).select('id')));
    },

    async deleteRoom(roomId) {
      await userId();
      one(ok<{ id: string }[]>(await db.from('rooms').delete().eq('id', roomId).select('id')));
    },

    async listShifts(id) {
      await userId();
      return ok<Parameters<typeof toShiftRow>[0][]>(await db.from('shifts')
        .select('staff_id, schedule, weekday, start_time, end_time, staff!inner(business_id)')
        .eq('staff.business_id', id).order('weekday').order('start_time')).map(toShiftRow);
    },

    async setShifts(staffId, schedule, rows) {
      await rpc('set_staff_shifts', { p_staff_id: staffId, p_schedule: schedule, p_shifts: rows.map((r) => ({ weekday: r.weekday, start: r.start, end: r.end })) });
    },

    async listOverrides(id, fromDay, toDay) {
      await userId();
      return ok<Parameters<typeof toOverride>[0][]>(await db.from('shift_overrides')
        .select('id, staff_id, day, start_time, end_time, staff!inner(business_id)')
        .eq('staff.business_id', id).gte('day', fromDay).lte('day', toDay).order('day').order('start_time')).map(toOverride);
    },

    async addOverride(o) {
      await userId();
      ok(await db.from('shift_overrides').insert({ staff_id: o.staffId, day: o.day, start_time: o.start, end_time: o.end }));
    },

    async deleteOverride(id) {
      await userId();
      one(ok<{ id: string }[]>(await db.from('shift_overrides').delete().eq('id', id).select('id')));
    },

    async listTimeOff(id, from, to) {
      await userId();
      return ok<Parameters<typeof toTimeOff>[0][]>(await db.from('time_off').select('id, staff_id, starts_at, ends_at, reason')
        .eq('business_id', id).lt('starts_at', to).gt('ends_at', from).order('starts_at')).map(toTimeOff);
    },

    async addTimeOff(businessId, t) {
      await userId();
      ok(await db.from('time_off').insert({ business_id: businessId, staff_id: t.staffId, starts_at: t.startsAt, ends_at: t.endsAt, reason: t.reason ?? '' }));
    },

    async deleteTimeOff(id) {
      await userId();
      one(ok<{ id: string }[]>(await db.from('time_off').delete().eq('id', id).select('id')));
    },

    async bookings(id, from, to, opts = {}) {
      const rows = await rpc<BizBookingRow[]>('business_bookings', {
        p_business_id: id, p_from: from, p_to: to, p_staff_id: opts.staffId ?? null, p_include_cancelled: opts.includeCancelled ?? false,
      });
      return rows.map(toBizBooking);
    },

    async addWalkIn(input) {
      const id = await rpc<unknown>('create_walk_in', {
        p_service_id: input.serviceId, p_staff_id: input.staffId, ...(input.start ? { p_start: input.start } : {}),
        p_person_name: input.name ?? '', p_person_phone: (input.phone ?? '').trim() || null,
        // the business backend is untyped; the key is left out when unset, so a server without 0048 still accepts walk-ins on services without size prices
        ...(input.size ? { p_size: input.size } : {}),
      });
      if (typeof id !== 'string') throw new AppError('unknown');
      return id;
    },

    async setStatus(bookingId, status) {
      await rpc('set_booking_status', { p_booking_id: bookingId, p_status: status });
    },

    async reviews(id, offset = 0) {
      return (await rpc<ReviewRow[]>('owner_reviews', { p_business_id: id, p_limit: 50, p_offset: offset })).map(toOwnerReview);
    },

    async replyToReview(reviewId, reply) {
      await rpc('reply_to_review', { p_review_id: reviewId, p_reply: reply });
    },

    async packages(id, phone) {
      const rows = await rpc<{ package_id: string; phone: string | null; person_name: string; service_id: string; service_name_ar: string; service_name_en: string;
        sessions_total: number; sessions_used: number; sessions_left: number; expires_on: string | null; note: string; created_at: string; closed: boolean }[]>(
        'business_packages', { p_business_id: id, p_phone: phone ?? null });
      return rows.map((r) => ({ id: r.package_id, phone: r.phone, personName: r.person_name, serviceId: r.service_id, serviceNameAr: r.service_name_ar,
        serviceNameEn: r.service_name_en ?? '', sessionsTotal: r.sessions_total, sessionsUsed: r.sessions_used, sessionsLeft: r.sessions_left,
        expiresOn: r.expires_on, note: r.note, createdAt: new Date(r.created_at).toISOString(), closed: r.closed }));
    },

    async savePackage(id, input) {
      return rpc<string>('save_package', { p_business_id: id, p_phone: input.phone, p_name: input.name, p_service_id: input.serviceId,
        p_sessions: input.sessions, p_expires_on: input.expiresOn ?? null, p_note: input.note ?? '' });
    },

    async closePackage(pkgId) {
      await rpc('close_package', { p_id: pkgId });
    },

    async clients(id, search, offset = 0) {
      return (await rpc<ClientRow[]>('business_clients', { p_business_id: id, p_search: search ?? null, p_limit: 50, p_offset: offset }))
        .map(toBizClient);
    },

    async clientHistory(id, phone) {
      return (await rpc<BizBookingRow[]>('client_history', { p_business_id: id, p_phone: phone })).map(toBizBooking);
    },

    // 0055: in business_venue_bookings' columns, so mapped as they are.
    async clientVenueHistory(id, phone) {
      return (await rpc<BizVenueBookingRow[]>('client_venue_history', { p_business_id: id, p_phone: phone })).map(toBizVenueBooking);
    },

    async setClientNote(id, phone, note) {
      await rpc('set_client_note', { p_business_id: id, p_phone: phone, p_note: note });
    },

    async myInvites() {
      return (await rpc<InviteRow[]>('my_staff_invites', {})).map(toInvite);
    },

    async answerInvite(staffId, accept) {
      await rpc('answer_staff_invite', { p_staff_id: staffId, p_accept: accept });
    },

    async leaveStaff(staffId) {
      await rpc('leave_staff', { p_staff_id: staffId });
    },

    async setMyPhotoVisible(staffId, visible) {
      await rpc('set_my_photo_visible', { p_staff_id: staffId, p_visible: visible });
    },

    async listPhotos(id) {
      await userId();
      return ok<{ id: string; path: string }[]>(await db.from('business_photos').select('id, path').eq('business_id', id).order('sort_order').order('created_at'));
    },

    async addPhoto(id, localUri) {
      await userId();
      const count = ok<{ id: string }[]>(await db.from('business_photos').select('id').eq('business_id', id)).length;
      if (count >= 6) throw new AppError('too_many_photos');
      const path = `business/${id}/${fileName()}`;
      await upload(path, localUri);
      try {
        return ok<{ id: string; path: string }>(await db.from('business_photos').insert({ business_id: id, path, sort_order: count }).select('id, path').single());
      } catch (e) {
        await db.storage.from('photos').remove([path]); // best effort: no row, no file
        throw e;
      }
    },

    async deletePhoto(photoId) {
      await userId();
      const row = one(ok<{ path: string }[]>(await db.from('business_photos').delete().eq('id', photoId).select('path')));
      await db.storage.from('photos').remove([row.path]); // best effort; the row is what the app shows
    },

    async setStaffPhoto(staffId, localUri) {
      await userId();
      const before = one(ok<{ photo_path: string | null }[]>(await db.from('staff').select('photo_path').eq('id', staffId))).photo_path;
      let path: string | null = null;
      if (localUri) {
        path = `staff/${staffId}/${fileName()}`;
        await upload(path, localUri);
      }
      one(ok<{ id: string }[]>(await db.from('staff').update({ photo_path: path }).eq('id', staffId).select('id')));
      if (before && before !== path) await db.storage.from('photos').remove([before]);
    },

    // Pet records (0039): only through these functions, which apply the access rules; checked here first, as the database does.
    async clinicPetRecords(businessId, petId) {
      return (await rpc<PetRecordRow[]>('clinic_pet_records', { p_business_id: businessId, p_pet_id: petId })).map(toPetRecord);
    },

    async saveClinicRecord(businessId, petId, input) {
      await userId();
      const problem = recordProblem(input, riyadhDay(new Date()));
      if (problem) throw new AppError(problem);
      const r = cleanRecord(input);
      return rpc<string>('save_clinic_record', {
        p_business_id: businessId, p_pet_id: petId, p_kind: r.kind, p_name: r.name, p_given_on: r.givenOn, p_next_due: r.nextDue,
        p_note: r.note, p_id: input.id ?? null,
      });
    },
  };

  // Whatever a method throws, callers only ever see an AppError.
  const guarded = {} as Record<string, unknown>;
  for (const [k, f] of Object.entries(api)) {
    guarded[k] = async (...args: unknown[]) => {
      try { return await (f as (...a: unknown[]) => Promise<unknown>)(...args); } catch (e) { throw pgError(e); }
    };
  }
  return guarded as unknown as BusinessBackend;
}
