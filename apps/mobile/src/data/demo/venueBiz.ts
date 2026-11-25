import { AppError, type AppErrorCode } from '@/lib/errors';
import { normalizeSaPhone } from '@/lib/phone';

import type { BizStatus, BizVenueBooking, BusinessStatus, VenueConfig } from '../bizTypes';
import type { BusinessBackend } from '../bizBackend';
import { VENUE, type Gender } from '../types';
import {
  applyVenueStatus, checkAddon, checkCapacity, checkOverride, checkPrices, checkSession, checkTerms, checkVenueDetails, currentTerms,
  overridesClash, VENUE_LIMITS, withFromPrice, type VenueModel,
} from '../venue';
import type { StoredBizVenueBooking } from './venueSeed';

const DAY_MS = 86_400_000;
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const fail = (code: AppErrorCode): never => { throw new AppError(code); };

/** What the venue methods need of demo business mode's state. */
export interface VenueBizState {
  businesses: { id: string; ownerId: string; categorySlug: string; status: BusinessStatus; cancelFreeHours: number; sections: { id: string; gender: Gender }[] }[];
  staff: { businessId: string; profileId: string | null; active: boolean }[];
  venues?: VenueModel[];
  venueBookings?: StoredBizVenueBooking[];
}
export interface DemoVenueBizContext<S> {
  now(): Date;
  open(): Promise<{ st: S; b: VenueBizState; uid: string }>;
  save(st: S): Promise<void>;
  newId(b: VenueBizState, kind: string): string;
}
type VenueMethods = Pick<BusinessBackend, 'venueConfig' | 'saveVenueDetails' | 'saveVenueCapacity' | 'saveVenueSession' | 'saveVenuePrices'
  | 'saveVenueOverride' | 'deleteVenueOverride' | 'saveVenueAddon' | 'publishVenueTerms' | 'venueBookings' | 'setVenueBookingStatus'
  | 'clientVenueHistory'>;

/** A venue's model, made empty for a venue saved before it had one. */
function modelOf(b: VenueBizState, businessId: string): VenueModel {
  const biz = b.businesses.find((x) => x.id === businessId)!;
  const found = (b.venues ??= []).find((m) => m.businessId === businessId);
  if (found) return found;
  const fresh: VenueModel = {
    businessId, approved: biz.status === 'approved', maxDaysAhead: 365, cancelFreeHours: biz.cancelFreeHours, venueType: null, amenities: [],
    sections: biz.sections.map((s) => ({ ...s, capacity: null })), sessions: [], overrides: [], addons: [], terms: [],
  };
  b.venues.push(fresh);
  return fresh;
}

/** The venue methods of demo business mode, with 0041's rules and order of refusals. */
export function createDemoVenueBiz<S>(ctx: DemoVenueBizContext<S>): VenueMethods {
  const isStaff = (b: VenueBizState, businessId: string, uid: string) => b.staff.some((s) => s.businessId === businessId && s.profileId === uid && s.active);
  /** The owner's config writes: forbidden for anyone else, invalid for a business that is not a venue. */
  const venueOwner = (b: VenueBizState, businessId: string, uid: string): VenueModel => {
    const biz = b.businesses.find((x) => x.id === businessId);
    if (!biz || biz.ownerId !== uid) fail('forbidden');
    if (biz!.categorySlug !== VENUE) fail('invalid');
    return modelOf(b, businessId);
  };
  const toBooking = (m: VenueModel, k: StoredBizVenueBooking, owner: boolean): BizVenueBooking => {
    const session = m.sessions.find((s) => s.id === k.sessionId);
    return copy({
      // The session's names as booked (0042); a booking saved before them takes the session's current names.
      id: k.id, sessionId: k.sessionId, sessionNameAr: k.sessionNameAr ?? session?.nameAr ?? '', sessionNameEn: k.sessionNameEn ?? session?.nameEn ?? '',
      day: k.day, start: k.start,
      end: k.end, status: k.status, personFirstName: k.personName.trim().split(/\s+/)[0] ?? '', personName: owner ? k.personName : null,
      personPhone: owner ? k.personPhone : null, guests: k.guests, priceLines: k.priceLines, total: k.total, notes: owner ? k.notes : null,
      termsVersion: m.terms.find((x) => x.id === k.termsId)?.version ?? null, termsAcceptedAt: k.termsAcceptedAt, lateCancel: k.lateCancel,
      cancelledAt: k.cancelledAt, createdAt: k.createdAt,
    });
  };

  return {
    async venueConfig(businessId) {
      const { b, uid } = await ctx.open();
      const biz = b.businesses.find((x) => x.id === businessId);
      if (!biz || (biz.ownerId !== uid && !isStaff(b, businessId, uid))) fail('not_found');
      if (biz!.categorySlug !== VENUE) {
        return { venueType: null, amenities: [], sections: biz!.sections.map((s) => ({ ...s, capacity: null })), sessions: [], overrides: [], addons: [], terms: null };
      }
      const m = modelOf(b, businessId);
      const config: VenueConfig = {
        venueType: m.venueType, amenities: m.amenities, sections: m.sections, sessions: withFromPrice(m.sessions, m.sections),
        overrides: [...m.overrides].sort((x, y) => x.startsOn.localeCompare(y.startsOn) || x.id.localeCompare(y.id)),
        addons: [...m.addons].sort((x, y) => x.nameAr.localeCompare(y.nameAr) || x.id.localeCompare(y.id)), terms: currentTerms(m),
      };
      return copy(config);
    },

    async saveVenueDetails(businessId, details) {
      const { st, b, uid } = await ctx.open();
      const m = venueOwner(b, businessId, uid);
      Object.assign(m, checkVenueDetails(details.venueType, details.amenities));
      await ctx.save(st);
    },

    async saveVenueCapacity(sectionId, capacity) {
      const { st, b, uid } = await ctx.open();
      const biz = b.businesses.find((x) => x.sections.some((s) => s.id === sectionId)) ?? fail('not_found');
      const m = venueOwner(b, biz.id, uid);
      const value = checkCapacity(capacity);
      const section = m.sections.find((s) => s.id === sectionId);
      if (section) section.capacity = value;
      else m.sections.push({ ...biz.sections.find((s) => s.id === sectionId)!, capacity: value });
      await ctx.save(st);
    },

    async saveVenueSession(businessId, input) {
      const { st, b, uid } = await ctx.open();
      const m = venueOwner(b, businessId, uid);
      const existing = input.id ? m.sessions.find((s) => s.id === input.id) ?? fail('not_found') : undefined;
      const v = checkSession(input);
      if ((!existing && m.sessions.length >= VENUE_LIMITS.sessions)
        || (v.active && !existing?.active && m.sessions.filter((s) => s.active).length >= VENUE_LIMITS.activeSessions)) fail('too_many');
      let id: string;
      if (existing) {
        Object.assign(existing, v);
        id = existing.id;
      } else {
        id = ctx.newId(b, 'v');
        m.sessions.push({ id, ...v, prices: [] });
      }
      await ctx.save(st);
      return id;
    },

    async saveVenuePrices(sessionId, sectionId, weekday, weekend) {
      const { st, b, uid } = await ctx.open();
      const owning = (b.venues ?? []).find((x) => x.sessions.some((s) => s.id === sessionId)) ?? fail('not_found');
      const m = venueOwner(b, owning.businessId, uid);
      if (!m.sections.some((s) => s.id === sectionId)) fail('invalid');
      const v = checkPrices(weekday, weekend);
      const session = m.sessions.find((s) => s.id === sessionId)!;
      session.prices = session.prices.filter((p) => p.sectionId !== sectionId);
      if (v) session.prices.push({ sectionId, weekday: v.weekday, weekend: v.weekend });
      await ctx.save(st);
    },

    async saveVenueOverride(businessId, input) {
      const { st, b, uid } = await ctx.open();
      const m = venueOwner(b, businessId, uid);
      const existing = input.id ? m.overrides.find((o) => o.id === input.id) ?? fail('not_found') : undefined;
      const v = checkOverride(input, { sessions: m.sessions.map((s) => s.id), sections: m.sections.map((s) => s.id) });
      if (!existing && m.overrides.length >= VENUE_LIMITS.overrides) fail('too_many');
      if (m.overrides.some((o) => o !== existing && overridesClash(o, v))) fail('overlap');
      let id: string;
      if (existing) {
        Object.assign(existing, v);
        id = existing.id;
      } else {
        id = ctx.newId(b, 'o');
        m.overrides.push({ id, ...v });
      }
      await ctx.save(st);
      return id;
    },

    async deleteVenueOverride(id) {
      const { st, b, uid } = await ctx.open();
      const m = (b.venues ?? []).find((x) => x.overrides.some((o) => o.id === id));
      const biz = m ? b.businesses.find((x) => x.id === m.businessId) : undefined;
      if (!m || biz?.ownerId !== uid) fail('not_found');
      m!.overrides = m!.overrides.filter((o) => o.id !== id);
      await ctx.save(st);
    },

    async saveVenueAddon(businessId, input) {
      const { st, b, uid } = await ctx.open();
      const m = venueOwner(b, businessId, uid);
      const existing = input.id ? m.addons.find((a) => a.id === input.id) ?? fail('not_found') : undefined;
      const v = checkAddon(input);
      if ((!existing && m.addons.length >= VENUE_LIMITS.addons)
        || (v.active && !existing?.active && m.addons.filter((a) => a.active).length >= VENUE_LIMITS.activeAddons)) fail('too_many');
      let id: string;
      if (existing) {
        Object.assign(existing, v);
        id = existing.id;
      } else {
        id = ctx.newId(b, 'u');
        m.addons.push({ id, ...v });
      }
      await ctx.save(st);
      return id;
    },

    async publishVenueTerms(businessId, body) {
      const { st, b, uid } = await ctx.open();
      const m = venueOwner(b, businessId, uid);
      const text = checkTerms(body);
      const current = currentTerms(m);
      if (current?.body === text) return current.id;
      const id = ctx.newId(b, 'w');
      m.terms.push({ id, version: (current?.version ?? 0) + 1, body: text, createdAt: ctx.now().toISOString() });
      await ctx.save(st);
      return id;
    },

    async venueBookings(businessId, from, to, includeCancelled = false) {
      const { b, uid } = await ctx.open();
      const biz = b.businesses.find((x) => x.id === businessId);
      const owner = biz?.ownerId === uid;
      if (!biz || (!owner && !isStaff(b, businessId, uid))) fail('forbidden');
      const f = Date.parse(from);
      const t = Date.parse(to);
      if (Number.isNaN(f) || Number.isNaN(t) || t <= f || t - f > 93 * DAY_MS) fail('invalid');
      const m = biz!.categorySlug === VENUE ? modelOf(b, businessId) : null;
      if (!m) return [];
      return (b.venueBookings ?? [])
        .filter((k) => k.businessId === businessId && Date.parse(k.start) < t && Date.parse(k.end) > f
          && (includeCancelled || !k.status.startsWith('cancelled')))
        .sort((x, y) => x.start.localeCompare(y.start) || x.id.localeCompare(y.id))
        .map((k) => toBooking(m, k, owner));
    },

    // 0055: one number's hall bookings, every status, latest first, as the owner sees them; the owner's only.
    async clientVenueHistory(businessId, phone) {
      const { b, uid } = await ctx.open();
      const biz = b.businesses.find((x) => x.id === businessId);
      if (!biz || biz.ownerId !== uid) fail('forbidden');
      const p = normalizeSaPhone(phone);
      const m = biz!.categorySlug === VENUE ? modelOf(b, businessId) : null;
      if (!m || p === null) return [];
      return (b.venueBookings ?? [])
        .filter((k) => k.businessId === businessId && k.personPhone === p)
        .sort((x, y) => y.start.localeCompare(x.start) || x.id.localeCompare(y.id))
        .map((k) => toBooking(m, k, true));
    },

    async setVenueBookingStatus(id, status: BizStatus) {
      const { st, b, uid } = await ctx.open();
      const k = (b.venueBookings ?? []).find((x) => x.id === id) ?? fail('not_found');
      const biz = b.businesses.find((x) => x.id === k.businessId)!;
      const others = (b.venueBookings ?? []).filter((x) => x.businessId === k.businessId && x.id !== k.id);
      applyVenueStatus(k, status, { booker: false, owner: biz.ownerId === uid, staff: isStaff(b, biz.id, uid) }, ctx.now(), biz.cancelFreeHours, others);
      await ctx.save(st);
    },
  };
}
