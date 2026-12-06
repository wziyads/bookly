import { calendarPeriods, CITIES as CITY_COORDS, hijriParts } from '@app/core';

import { riyadhDay } from '@/lib/dates';
import { AppError } from '@/lib/errors';

import type { AdminBackend } from '../adminBackend';
import { ADMIN_LIMITS, reviewedDetails, type AdminBusiness, type AdminCity, type AdminPeriod, type AdminStatus } from '../adminTypes';
import type { BusinessStatus } from '../bizTypes';
import type { Category, City, Session } from '../types';
import type { BizState } from './biz';
import { handleBusinessReports, listBusinessReports, type BusinessReportHost } from './businessReports';
import type { StoredBooking } from './rules';
import { authorKey, ensureReports, ensureReviews, handleReports, openReports, sorted, toAdminReview, type ReviewHost } from './reviews';
import { BUSINESSES, CATEGORIES, CITIES, ids } from './seed';

/** Admin edits in demo mode. They outlive sign-out, like the real reference data. */
export interface AdminState {
  status: Record<string, { status: BusinessStatus; note: string; changedAt?: string }>;
  periods: AdminPeriod[];
  cities: AdminCity[];
  categories: Category[];
  seq: number;
}
interface Host extends ReviewHost, BusinessReportHost { admin?: AdminState; biz?: BizState; bookings: StoredBooking[]; profile: { fullName: string } | null }
export interface DemoAdminContext {
  now(): Date;
  load(): Promise<Host>;
  need(): Promise<{ st: Host; session: Session }>;
  save(st: Host): Promise<void>;
  isAdmin: boolean;
}

const DAY_MS = 86_400_000;
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const fail = (code: ConstructorParameters<typeof AppError>[0]): never => { throw new AppError(code); };
const dayNum = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY_MS;

/** A business waiting for approval, so the admin list has something to decide on. */
export const PENDING_SAMPLE = {
  id: '00000000-0000-4000-8000-b00000000099', nameAr: 'صالون الريادة', nameEn: 'Al Riyada Salon', categorySlug: 'barber',
  cityId: ids.buraydah, district: 'حي الريان', districtEn: 'Al Rayyan', serves: 'men' as const, crNumber: '1131000150', phone: null,
  ownerName: 'عبدالله القحطاني', ownerPhone: '+966500000150', services: 3, staff: 2, photos: 0,
};
const SEED_OWNERS: Record<string, { name: string; phone: string; cr: string; licence?: string }> = {
  [ids.barber]: { name: 'ماجد الحربي', phone: '+966500000111', cr: '1131000111' },
  [ids.spa]: { name: 'نورة السالم', phone: '+966500000112', cr: '1131000112' },
  [ids.events]: { name: 'هيا الدوسري', phone: '+966500000113', cr: '1131000113' },
  [ids.petClinic]: { name: 'فيصل الرشيد', phone: '+966500000114', cr: '1131000114', licence: 'VET-2025/041' },
  [ids.venue]: { name: 'عبدالرحمن الريان', phone: '+966500000115', cr: '1131000115' },
};

export function initialAdmin(now: Date): AdminState {
  const year = hijriParts(riyadhDay(now)).year;
  let n = 0;
  const periods = [year, year + 1, year + 2]
    .flatMap((y) => calendarPeriods(y).map((p) => ({
      id: `30000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, kind: p.kind, hijriYear: y, startsOn: p.startsOn, endsOn: p.endsOn, adjusted: false,
    })))
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  return {
    status: { [PENDING_SAMPLE.id]: { status: 'pending', note: '' } },
    periods,
    cities: CITIES.map((c) => ({ ...c, lat: CITY_COORDS[c.slug].lat, lng: CITY_COORDS[c.slug].lng })),
    categories: copy(CATEGORIES),
    seq: 0,
  };
}

/** Seed businesses an admin took off the list (customers cannot find them). */
export const hiddenSeedIds = (st: Host): Set<string> =>
  new Set(Object.entries(st.admin?.status ?? {}).filter(([, v]) => v.status !== 'approved').map(([id]) => id));
export const customerCities = (st: Host): City[] =>
  st.admin ? st.admin.cities.map(({ id, slug, nameAr, nameEn }) => ({ id, slug, nameAr, nameEn })) : copy(CITIES);
export const customerCategories = (st: Host): Category[] => copy(st.admin?.categories ?? CATEGORIES);

export function createDemoAdmin(ctx: DemoAdminContext): AdminBackend {
  const open = async () => {
    const { st, session } = await ctx.need();
    if (!ctx.isAdmin) fail('forbidden');
    st.admin ??= initialAdmin(ctx.now());
    return { st, a: st.admin, session };
  };
  const nowMs = () => ctx.now().getTime();

  const rows = (st: Host, a: AdminState, session: Session): AdminBusiness[] => {
    const future = (start: string) => Date.parse(start) >= nowMs();
    const seed = BUSINESSES.map((b): AdminBusiness => {
      const owner = SEED_OWNERS[b.id] ?? { name: '', phone: null, cr: '1131000100', licence: undefined };
      return {
        id: b.id, nameAr: b.nameAr, nameEn: b.nameEn, categorySlug: b.categorySlug, cityId: b.cityId, district: b.district, districtEn: b.districtEn, serves: b.serves,
        status: a.status[b.id]?.status ?? 'approved', statusNote: a.status[b.id]?.note ?? '', crNumber: owner.cr, phone: b.phone,
        ownerName: owner.name, ownerPhone: owner.phone, services: b.services.length, staff: b.staff.length, photos: b.photos.length,
        upcoming: st.bookings.filter((k) => k.businessId === b.id && k.status === 'confirmed' && future(k.start)).length,
        createdAt: '2026-11-01T09:00:00.000Z', vetLicence: owner.licence ?? null, venueType: b.venueType ?? null, statusChangedAt: a.status[b.id]?.changedAt ?? null,
      };
    });
    const { id, ...sample } = PENDING_SAMPLE;
    const pending: AdminBusiness = {
      id, ...sample, status: a.status[id]?.status ?? 'pending', statusNote: a.status[id]?.note ?? '', upcoming: 0,
      createdAt: new Date(nowMs() - DAY_MS).toISOString(), vetLicence: null, venueType: null, statusChangedAt: a.status[id]?.changedAt ?? null,
    };
    const biz = st.biz;
    const registered = (biz?.businesses ?? []).map((x): AdminBusiness => ({
      id: x.id, nameAr: x.nameAr, nameEn: x.nameEn, categorySlug: x.categorySlug, cityId: x.cityId, district: x.district, districtEn: x.districtEn ?? '', serves: x.serves,
      status: x.status, statusNote: x.statusNote ?? '', crNumber: x.crNumber, phone: x.phone,
      ownerName: st.profile?.fullName ?? '', ownerPhone: session.phone || null,
      services: biz!.services.filter((s) => s.businessId === x.id && s.active).length,
      staff: biz!.staff.filter((s) => s.businessId === x.id && s.active).length,
      photos: (biz!.photos ?? []).filter((p) => p.businessId === x.id).length,
      // As admin_businesses (0041): a venue's upcoming venue bookings count too.
      upcoming: biz!.bookings.filter((k) => k.businessId === x.id && k.status === 'confirmed' && future(k.start)).length
        + (biz!.venueBookings ?? []).filter((k) => k.businessId === x.id && k.status === 'confirmed' && future(k.start)).length,
      createdAt: new Date(nowMs()).toISOString(), vetLicence: x.vetLicence ?? null, statusChangedAt: x.statusChangedAt ?? null,
      venueType: (biz!.venues ?? []).find((m) => m.businessId === x.id)?.venueType ?? null,
    }));
    return [...seed, pending, ...registered];
  };

  const order = (x: AdminBusiness, y: AdminBusiness) =>
    Number(x.status !== 'pending') - Number(y.status !== 'pending')
    || (x.status === 'pending' && y.status === 'pending' ? x.createdAt.localeCompare(y.createdAt) : 0)
    || x.nameAr.localeCompare(y.nameAr);

  return {
    async listBusinesses(status) {
      const { st, a, session } = await open();
      return copy(rows(st, a, session).filter((b) => !status || b.status === status).sort(order));
    },

    async setBusinessStatus(id, status: AdminStatus, note = '', seen) {
      const { st, a, session } = await open();
      const current = rows(st, a, session).find((b) => b.id === id) ?? fail('not_found');
      // As 0066: a closed business cannot be changed, and closing is the owner's act: the admin never sets it.
      if (current.status === 'closed') fail('invalid_transition');
      if (!['approved', 'rejected', 'suspended'].includes(status)) fail('invalid');
      if (current.status === status) fail('invalid_transition');
      let text = (note ?? '').trim();
      if (status === 'approved') {
        text = '';
        // As 0052: an approval is of the details the admin saw (a rejection or suspension ignores them).
        const stored = reviewedDetails(current); // the licence as '' when there is none
        if (seen && (seen.nameAr !== stored.nameAr || seen.crNumber !== stored.crNumber || seen.vetLicence !== stored.vetLicence)) fail('details_changed');
      } else if (!text) fail('note_required');
      else if (text.length > ADMIN_LIMITS.noteMax) fail('too_long');
      const own = st.biz?.businesses.find((x) => x.id === id);
      if (own) {
        own.status = status;
        own.statusNote = text;
        own.statusChangedAt = ctx.now().toISOString();
      } else {
        a.status[id] = { status, note: text, changedAt: ctx.now().toISOString() };
      }
      // As 0068: any decision answers the open reports.
      handleBusinessReports(st, id, ctx.now().toISOString());
      await ctx.save(st);
    },

    async listPeriods() {
      const { st, a } = await open();
      await ctx.save(st);
      return copy([...a.periods].sort((x, y) => x.startsOn.localeCompare(y.startsOn)));
    },

    async setPeriod(id, startsOn, endsOn) {
      const { st, a } = await open();
      const p = a.periods.find((x) => x.id === id) ?? fail('not_found');
      const s = dayNum(startsOn);
      const e = dayNum(endsOn);
      if (!Number.isInteger(s) || !Number.isInteger(e) || e < s) fail('invalid');
      if (Math.abs(s - dayNum(p.startsOn)) > ADMIN_LIMITS.periodMoveDays || Math.abs(e - dayNum(p.endsOn)) > ADMIN_LIMITS.periodMoveDays) fail('invalid');
      const days = e - s + 1;
      if ((p.kind === 'ramadan' && days !== 29 && days !== 30) || (p.kind !== 'ramadan' && (days < 1 || days > 5))) fail('invalid');
      if (a.periods.some((o) => o.id !== id && dayNum(o.startsOn) <= e && dayNum(o.endsOn) >= s)) fail('period_overlap');
      Object.assign(p, { startsOn, endsOn, adjusted: true });
      await ctx.save(st);
    },

    async listReviews(hidden, offset = 0, reported) {
      const { st } = await open();
      let list = sorted(ensureReviews(st)).filter((r) => hidden === undefined || r.hidden === hidden);
      if (reported) {
        // Only those with an open report, the oldest open report first (the sort is stable: newest review first among equals).
        const first = (id: string) => openReports(st, id).map((q) => q.createdAt).sort()[0];
        list = list.filter((r) => openReports(st, r.id).length > 0).sort((a, b) => first(a.id).localeCompare(first(b.id)));
      }
      return copy(list.slice(offset, offset + 50).map((r) => toAdminReview(r, st)));
    },

    async setReviewHidden(id, hidden) {
      const { st } = await open();
      const r = ensureReviews(st).find((x) => x.id === id) ?? fail('not_found');
      r.hidden = hidden;
      handleReports(st, [id], ctx.now().toISOString());
      await ctx.save(st);
    },

    async keepReview(id) {
      const { st } = await open();
      if (!ensureReviews(st).some((x) => x.id === id)) fail('not_found');
      handleReports(st, [id], ctx.now().toISOString());
      await ctx.save(st);
    },

    async removeReviewReply(id) {
      const { st } = await open();
      const r = ensureReviews(st).find((x) => x.id === id) ?? fail('not_found');
      Object.assign(r, { reply: null, repliedAt: null, replyLocked: true });
      handleReports(st, [id], ctx.now().toISOString());
      await ctx.save(st);
    },

    async setReviewerBlocked(id, blocked) {
      const { st } = await open();
      if (typeof blocked !== 'boolean') fail('invalid');
      const all = ensureReviews(st);
      const key = authorKey(all.find((x) => x.id === id) ?? fail('not_found'));
      ensureReports(st);
      const blocks = new Set(st.reviewBlocks ?? []);
      if (blocked) {
        blocks.add(key);
        const theirs = all.filter((x) => authorKey(x) === key);
        for (const x of theirs) x.hidden = true;
        handleReports(st, theirs.map((x) => x.id), ctx.now().toISOString());
      } else {
        blocks.delete(key); // shows nothing again by itself
      }
      st.reviewBlocks = [...blocks];
      await ctx.save(st);
    },

    async listBusinessReports() {
      const { st, a, session } = await open();
      // Only an approved business is listed (a seed one unless the admin took it off; a registered one by its own status).
      const named = (id: string) => {
        const row = rows(st, a, session).find((b) => b.id === id);
        return row && row.status === 'approved' ? { nameAr: row.nameAr, nameEn: row.nameEn } : null;
      };
      return copy(listBusinessReports(st, named));
    },

    async keepBusiness(id) {
      const { st, a, session } = await open();
      if (!rows(st, a, session).some((b) => b.id === id)) fail('not_found');
      handleBusinessReports(st, id, ctx.now().toISOString());
      await ctx.save(st);
    },

    async listCities() {
      const { st, a } = await open();
      await ctx.save(st);
      return copy(a.cities);
    },

    async saveCity(input) {
      const { st, a } = await open();
      const nameAr = (input.nameAr ?? '').trim();
      const nameEn = (input.nameEn ?? '').trim();
      if (!nameAr || !nameEn) fail('name_required');
      if (!ADMIN_LIMITS.slug.test(input.slug ?? '')) fail('invalid');
      const { lat, lng } = ADMIN_LIMITS.saudi;
      if (!(input.lat >= lat[0] && input.lat <= lat[1] && input.lng >= lng[0] && input.lng <= lng[1])) fail('invalid');
      if (a.cities.some((c) => c.slug === input.slug && c.id !== input.id)) fail('duplicate');
      let id = input.id;
      if (id) {
        const c = a.cities.find((x) => x.id === id) ?? fail('not_found');
        Object.assign(c, { slug: input.slug, nameAr, nameEn, lat: input.lat, lng: input.lng });
      } else {
        id = `30000000-0000-4000-8000-c${String(++a.seq).padStart(11, '0')}`;
        a.cities.push({ id, slug: input.slug, nameAr, nameEn, lat: input.lat, lng: input.lng });
      }
      await ctx.save(st);
      return id;
    },

    async saveCategory(slug, nameAr, nameEn) {
      const { st, a } = await open();
      const c = a.categories.find((x) => x.slug === slug) ?? fail('not_found');
      const ar = (nameAr ?? '').trim();
      const en = (nameEn ?? '').trim();
      if (!ar || !en) fail('name_required');
      Object.assign(c, { nameAr: ar, nameEn: en });
      await ctx.save(st);
    },
  };
}
