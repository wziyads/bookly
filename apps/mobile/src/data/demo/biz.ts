import { addDays, riyadhDay } from '@/lib/dates';
import { toLatinDigits } from '@/lib/digits';
import { AppError } from '@/lib/errors';
import { normalizeSaPhone } from '@/lib/phone';
import { isWallTime, shiftsOverlap } from '@/lib/shifts';

import type { BusinessBackend } from '../bizBackend';
import {
  cleanLicence, identityLocked, NO_SITE_VISITS, SITE_VISIT_MINUTES, VET_LICENCE,
  type BizBooking, type BizClient, type BizPet, type BizRoom, type BizService, type BizSettings, type BizStaff, type ClientPackage,
  type ShiftOverride, type ShiftRow, type TimeOff,
} from '../bizTypes';
import { RECORD_LIMITS, recordProblem, SIZE_PRICE_MAX } from '../pets';
import { HOME_VISIT_CATEGORIES, PET_CLINIC, PET_SIZES, VENUE, type BookingStatus, type Gender, type Session, type SizePrices } from '../types';
import { venueUnavailable, type VenueModel } from '../venue';
import { buildSample } from './bizSample';
import { createDemoVenueBiz } from './venueBiz';
import { venueSample, type StoredBizVenueBooking } from './venueSeed';
import { sortRecords, toPetRecord, writeRecord, type StoredPetRecord } from './petRecords';
import { reviewTextOk } from './reviewWords';
import { ensureReviews, sorted, toOwnerReview, type ReviewHost } from './reviews';

const MIN = 60_000;
const DAY_MS = 86_400_000;
const MAX_RANGE = 31 * DAY_MS;
const CORRECTION_MS = 7 * DAY_MS;
const SLOT_INTERVALS = [5, 10, 15, 20, 30, 60];
/** The database defaults, also for businesses saved before home visits. */
const HOME_DEFAULTS = { homeVisits: false, homeRadiusKm: 10, homeFee: 0, homeTravelMin: 30 };
/** Off by default, also for businesses saved before group bookings; event services only (spec 8.4). */
const GROUP_DEFAULTS = { groupBookings: false };
const GROUP_CATEGORY = 'event_service';
const ACTIVE: BookingStatus[] = ['pending_payment', 'confirmed', 'completed', 'no_show'];
/** What closing a business cancels, when it starts later (as close_business). */
const CLOSABLE: BookingStatus[] = ['pending_payment', 'confirmed'];

export interface StoredBizBooking {
  id: string; businessId: string; serviceId: string; staffId: string; roomId: string | null;
  start: string; end: string; busyUntil: string; status: BookingStatus; source: 'app' | 'walk_in';
  personName: string; personPhone: string | null; personGender: Gender | null; notes: string; price: number; lateCancel: boolean;
  /** A home visit (state saved before home visits has none): busy from start − travel, with the fee and the place. */
  busyFrom?: string; atHome?: boolean; travelFee?: number; homeLat?: number; homeLng?: number; homeAddress?: string;
  /** A person of a group booking (demo business mode makes none; state may carry one); `forSelf` false is a guest. */
  groupId?: string; forSelf?: boolean;
  /** A pet clinic's booking: the pet (its name is the person's name) and the name on its owner's profile, who is the client. */
  pet?: BizPet & { id: string }; bookerName?: string;
  /** When the booking was cancelled (state saved before pet records has none: counted as before the visit). */
  cancelledAt?: string;
}
type Biz = BizSettings & { ownerId: string; statusNote?: string; statusChangedAt?: string };
/** `siteVisit`: a venue's site visit (0043), set only through setSiteVisits and never listed with the services. */
type Svc = BizService & { businessId: string; siteVisit?: boolean };
type Stf = BizStaff & { businessId: string; profileId: string | null; declined: boolean };
type Rm = BizRoom & { businessId: string };
type Off = TimeOff & { businessId: string };

export interface StoredPackage {
  id: string; businessId: string; phone: string | null; personName: string; serviceId: string; sessionsTotal: number; sessionsUsed: number;
  expiresOn: string | null; note: string; createdAt: string; closedAt: string | null; uses: string[];
}
export interface BizState {
  businesses: Biz[]; services: Svc[]; staff: Stf[]; rooms: Rm[]; shifts: ShiftRow[]; overrides: ShiftOverride[];
  timeOff: Off[]; bookings: StoredBizBooking[]; notes: { businessId: string; phone: string; note: string }[]; seq: number;
  photos?: { id: string; businessId: string; path: string; sortOrder: number }[];
  packages?: StoredPackage[];
  /** The records of the sample clinics' pets: the clinics' own and the sample ones. */
  petRecords?: StoredPetRecord[];
  /** Registered venues' config and bookings (state saved before venues has none). */
  venues?: VenueModel[]; venueBookings?: StoredBizVenueBooking[];
}
export const emptyBiz = (): BizState => ({
  businesses: [], services: [], staff: [], rooms: [], shifts: [], overrides: [], timeOff: [], bookings: [], notes: [], seq: 0, photos: [],
});

interface Host extends ReviewHost { biz?: BizState }
export interface DemoBizContext {
  now(): Date;
  need(): Promise<{ st: Host; session: Session }>;
  save(st: Host): Promise<void>;
}

const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+03:00`);
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const fail = (code: ConstructorParameters<typeof AppError>[0]): never => { throw new AppError(code); };

function cleanName(s: string): string {
  const v = (s ?? '').trim();
  if (!v) fail('name_required');
  if (v.length > 80) fail('too_long');
  return v;
}
/** Empty means none; otherwise a Saudi mobile, as the database requires. */
function optionalPhone(s: string | null | undefined): string | null {
  if (s == null || toLatinDigits(s).trim() === '') return null;
  return normalizeSaPhone(s) ?? fail('invalid_phone');
}
/** A group's guest carries the booker's number: the booker is the client, through their own row (as the database). */
const isGuest = (k: StoredBizBooking) => k.groupId !== undefined && k.forSelf === false;
const isInt = (n: unknown, min: number, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
/** Two decimals at most (as numeric(10,2) and the size-price check keep them). */
const isCents = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
/** Size prices as the database checks them (0037): exactly the three sizes, each 0 to 10,000 with two decimals at most. */
function validSizePrices(v: unknown): v is SizePrices {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return Object.keys(o).every((k) => (PET_SIZES as readonly string[]).includes(k))
    && PET_SIZES.every((s) => inRange(o[s], 0, SIZE_PRICE_MAX) && isCents(o[s] as number));
}
const inRange = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;

function toClientPackage(b: BizState, p: StoredPackage): ClientPackage {
  const s = b.services.find((x) => x.id === p.serviceId);
  return { id: p.id, phone: p.phone, personName: p.personName, serviceId: p.serviceId, serviceNameAr: s?.nameAr ?? '', serviceNameEn: s?.nameEn ?? '',
    sessionsTotal: p.sessionsTotal, sessionsUsed: p.sessionsUsed, sessionsLeft: p.sessionsTotal - p.sessionsUsed, expiresOn: p.expiresOn, note: p.note,
    createdAt: p.createdAt, closed: p.closedAt !== null };
}
/** Mirrors the database trigger: completing uses a session of the oldest open package; undoing gives it back. */
function applyPackageUse(b: BizState, k: StoredBizBooking, before: BookingStatus) {
  const all = b.packages ?? [];
  if (k.status === 'completed' && before !== 'completed') {
    if (!k.personPhone || all.some((p) => p.uses.includes(k.id))) return;
    const day = riyadhDay(new Date(k.start));
    const p = all.filter((x) => x.businessId === k.businessId && x.phone === k.personPhone && x.serviceId === k.serviceId && !x.closedAt
      && x.sessionsUsed < x.sessionsTotal && (!x.expiresOn || x.expiresOn >= day)
      && day >= riyadhDay(new Date(x.createdAt))) // a visit from before the package was sold never uses it
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id))[0];
    if (p) { p.uses.push(k.id); p.sessionsUsed += 1; }
  } else if (before === 'completed' && k.status !== 'completed') {
    const p = all.find((x) => x.uses.includes(k.id));
    if (p) { p.uses = p.uses.filter((u) => u !== k.id); p.sessionsUsed = Math.max(0, p.sessionsUsed - 1); }
  }
}

const VISIT_NAME = { nameAr: 'زيارة معاينة', nameEn: 'Site visit' };
/** A section's site visit (0043): free, at the venue, offered while someone there receives visitors. */
const visitService = (id: string, businessId: string, sectionId: string, minutes: number, staffIds: string[]): Svc => ({
  id, businessId, sectionId, ...VISIT_NAME, durationMin: minutes, bufferMin: 0, price: 0, sameGenderStaff: false, throughPrayer: false,
  needsRoom: false, active: staffIds.length > 0, staffIds, homeVisit: false, sizePrices: null, siteVisit: true,
});

/**
 * A registered venue's site visits: on, 30 minutes, received by its first section's supervisor on Saturday to Thursday
 * 16:00–22:00 (a visit per section; the other's is not offered, nobody receives visitors there), and two visits booked:
 * yesterday at 4:30 pm (done) and tomorrow at 4 pm, by the customer who held an event in the hall last night (venueSample),
 * so only the first is tagged «زائر».
 */
function siteVisitSample(businessId: string, sections: { id: string; gender: Gender }[], supervisorId: string, now: Date, newId: (kind: string) => string) {
  const services = sections.map((s, i) => visitService(newId('d'), businessId, s.id, 30, i === 0 ? [supervisorId] : []));
  const shifts: ShiftRow[] = [6, 0, 1, 2, 3, 4].map((weekday) => ({ staffId: supervisorId, schedule: 'regular', weekday, start: '16:00', end: '22:00' }));
  const today = riyadhDay(now);
  const visit = (day: string, hhmm: string, status: BookingStatus, personName: string, personPhone: string, personGender: Gender): StoredBizBooking => {
    const start = new Date(at(day, hhmm)).toISOString();
    const end = new Date(at(day, hhmm) + 30 * MIN).toISOString();
    return { id: newId('k'), businessId, serviceId: services[0].id, staffId: supervisorId, roomId: null, start, end, busyUntil: end, busyFrom: start,
      status, source: 'app', personName, personPhone, personGender, notes: '', price: 0, lateCancel: false };
  };
  const bookings = [
    visit(addDays(today, -1), '16:30', 'completed', 'منيرة العتيبي', '+966500000311', 'female'),
    visit(addDays(today, 1), '16:00', 'confirmed', 'خالد الشمري', '+966500000312', 'male'),
  ];
  return { services, shifts, bookings };
}

export function createDemoBiz(ctx: DemoBizContext): BusinessBackend {
  const open = async () => {
    const { st, session } = await ctx.need();
    st.biz ??= emptyBiz();
    return { st, b: st.biz, uid: session.userId, phone: session.phone };
  };
  const newId = (b: BizState) => (kind: string) => `20000000-0000-4000-8000-${kind}${String(++b.seq).padStart(11, '0')}`;

  const findBiz = (b: BizState, id: string) => b.businesses.find((x) => x.id === id);
  /** As closing_summary: upcoming bookings (a group once) and hall bookings, and the packages with sessions left. */
  const closing = (b: BizState, id: string) => {
    const now = ctx.now().getTime();
    const today = riyadhDay(ctx.now());
    const upcoming = (k: { businessId: string; status: BookingStatus; start: string }) =>
      k.businessId === id && CLOSABLE.includes(k.status) && Date.parse(k.start) > now;
    return {
      upcoming: new Set(b.bookings.filter(upcoming).map((k) => k.groupId ?? k.id)).size + (b.venueBookings ?? []).filter(upcoming).length,
      packages: (b.packages ?? []).filter((p) => p.businessId === id && !p.closedAt && p.sessionsUsed < p.sessionsTotal && (!p.expiresOn || p.expiresOn >= today)).length,
    };
  };
  const myStaffRow = (b: BizState, businessId: string, uid: string) =>
    b.staff.find((s) => s.businessId === businessId && s.profileId === uid && s.active);
  /** Owner only; a business the user cannot see is not_found. */
  const owned = (b: BizState, id: string, uid: string): Biz => {
    const biz = findBiz(b, id) ?? fail('not_found');
    if (biz.ownerId !== uid) return myStaffRow(b, id, uid) ? fail('forbidden') : fail('not_found');
    return biz;
  };
  /** Owner or linked active staff. */
  const member = (b: BizState, id: string, uid: string) => {
    const biz = findBiz(b, id) ?? fail('not_found');
    const mine = myStaffRow(b, id, uid);
    if (biz.ownerId !== uid && !mine) fail('not_found');
    return { biz, owner: biz.ownerId === uid, mine };
  };
  /** A closed business takes on nothing new: no package sold, no service or team member added (0066). */
  const refuseClosed = (biz: Biz) => { if (biz.status === 'closed') fail('forbidden'); };
  const sectionOf = (biz: Biz, sectionId: string) => biz.sections.find((s) => s.id === sectionId) ?? fail('invalid');

  const dayShifts = (b: BizState, staffId: string, day: string): [number, number][] => {
    const ov = b.overrides.filter((o) => o.staffId === staffId && o.day === day);
    const src = ov.length ? ov : b.shifts.filter((s) => s.staffId === staffId && s.schedule === 'regular' && s.weekday === weekdayOf(day));
    return src.map((s) => {
      const a = at(day, s.start);
      let e = at(day, s.end);
      if (e <= a) e += DAY_MS;
      return [a, e];
    });
  };
  const conflict = (b: BizState, k: StoredBizBooking): boolean => {
    if (k.status !== 'confirmed' || k.source !== 'app') return false;
    const s = Date.parse(k.busyFrom ?? k.start);
    const e = Date.parse(k.busyUntil);
    const staff = b.staff.find((m) => m.id === k.staffId);
    if (!staff?.active) return true;
    // As _booking_conflict (0051): a venue's site visit is also flagged while a venue booking or closure overlaps it, made before or after.
    const venue = (b.venues ?? []).find((m) => m.businessId === k.businessId);
    if (venue && venueUnavailable(venue, b.venueBookings ?? [], s, e)) return true;
    if (b.timeOff.some((t) => t.businessId === k.businessId && (t.staffId === null || t.staffId === k.staffId)
      && Date.parse(t.startsAt) < e && Date.parse(t.endsAt) > s)) return true;
    const day = riyadhDay(new Date(s));
    return ![...dayShifts(b, k.staffId, day), ...dayShifts(b, k.staffId, addDays(day, -1))].some(([a, f]) => a <= s && f >= e);
  };
  /** `history`: a client's history, which names the pet's kind only (as client_history). */
  const toBooking = (b: BizState, k: StoredBizBooking, full: boolean, history = false): BizBooking => {
    const sv = b.services.find((x) => x.id === k.serviceId)!;
    const st = b.staff.find((x) => x.id === k.staffId)!;
    return {
      id: k.id, serviceId: k.serviceId, serviceNameAr: sv.nameAr, serviceNameEn: sv.nameEn, staffId: k.staffId, staffName: st.name,
      roomId: k.roomId, start: k.start, end: k.end, busyUntil: k.busyUntil, status: k.status, source: k.source,
      personFirstName: k.personName.trim().split(' ')[0] ?? '', personName: full ? k.personName : null,
      personPhone: full ? k.personPhone : null, personGender: k.personGender, notes: full ? k.notes : null,
      price: k.price, lateCancel: k.lateCancel, conflict: conflict(b, k), siteVisit: sv.siteVisit === true,
      atHome: k.atHome ?? false, travelFee: k.travelFee ?? 0, homeAddress: full ? k.homeAddress ?? null : null,
      homeLat: full ? k.homeLat ?? null : null, homeLng: full ? k.homeLng ?? null : null,
      groupId: k.groupId ?? null, groupSize: k.groupId ? b.bookings.filter((x) => x.groupId === k.groupId).length : null,
      busyFrom: k.busyFrom ?? k.start, petId: k.pet?.id ?? null,
      pet: !k.pet || !full ? null
        : history ? { species: k.pet.species, breed: null, size: null, sex: null, birthDate: null }
          : { species: k.pet.species, breed: k.pet.breed, size: k.pet.size, sex: k.pet.sex, birthDate: k.pet.birthDate },
    };
  };
  const publicService = ({ businessId: _b, ...s }: Svc): BizService => copy({ ...s, homeVisit: s.homeVisit ?? false, sizePrices: s.sizePrices ?? null });
  // State saved before the English job title (0071) has none: '' (the Arabic shows).
  const publicStaff = ({ businessId: _b, profileId, declined: _d, ...s }: Stf): BizStaff => copy({ ...s, titleEn: s.titleEn ?? '', linked: profileId !== null });
  const publicRoom = ({ businessId: _b, ...r }: Rm): BizRoom => copy(r);
  // State saved before pet clinics has no licence: none; before the English text (0063), none.
  const publicSettings = ({ ownerId: _o, ...s }: Biz): BizSettings => copy({ ...HOME_DEFAULTS, ...GROUP_DEFAULTS, ...s, vetLicence: s.vetLicence ?? null, districtEn: s.districtEn ?? '', descriptionEn: s.descriptionEn ?? '' });

  const validateServiceStaff = (b: BizState, businessId: string, sectionId: string, staffIds: string[]) => {
    for (const id of staffIds) {
      const m = b.staff.find((s) => s.id === id);
      if (!m || m.businessId !== businessId || m.sectionId !== sectionId) fail('invalid');
    }
  };
  const staffOf = (b: BizState, staffId: string, uid: string) => {
    const m = b.staff.find((s) => s.id === staffId) ?? fail('not_found');
    owned(b, m.businessId, uid);
    return m;
  };
  const refuseIfBooked = (b: BizState, pred: (k: StoredBizBooking) => boolean) => { if (b.bookings.some(pred)) fail('in_use'); };
  const invitesFor = (b: BizState, phone: string) => b.staff.filter((s) => s.profileId === null && s.active && !s.declined
    && s.phone !== null && s.phone === normalizeSaPhone(phone)
    && ['pending', 'approved'].includes(findBiz(b, s.businessId)?.status ?? ''));

  /** The clinic's owner or one of its active staff (as clinic_pet_records and save_clinic_record): forbidden otherwise. */
  const clinicOf = (b: BizState, id: string, uid: string): Biz => {
    const biz = findBiz(b, id);
    if (!biz || (biz.ownerId !== uid && !myStaffRow(b, id, uid))) fail('forbidden');
    return biz as Biz;
  };
  const petBookings = (b: BizState, businessId: string, petId: string) => b.bookings.filter((k) => k.businessId === businessId && k.pet?.id === petId);
  /** Cancelled before its visit: the visit never happened (a cancellation without a time counts as before). */
  const cancelledBefore = (k: StoredBizBooking) => k.status.startsWith('cancelled') && (k.cancelledAt === undefined || k.cancelledAt < k.start);
  const correctable = (r: StoredPetRecord, now: Date) => now.getTime() < Date.parse(r.createdAt) + RECORD_LIMITS.correctionDays * DAY_MS;

  const venueApi = createDemoVenueBiz<Host>({
    now: ctx.now, open, save: ctx.save, newId: (b, kind) => newId(b as BizState)(kind),
  });

  const api: BusinessBackend = {
    ...venueApi,
    // Site visits (0043), with 0043's rules and order of refusals.
    async siteVisits(id) {
      const { b, uid } = await open();
      const { biz } = member(b, id, uid);
      if (biz.categorySlug !== VENUE) return { ...NO_SITE_VISITS };
      const visits = b.services.filter((s) => s.businessId === id && s.siteVisit);
      const live = visits.find((s) => s.active) ?? visits[0];
      return {
        supported: true, on: visits.some((s) => s.active), minutes: live?.durationMin ?? NO_SITE_VISITS.minutes,
        staffIds: [...new Set(visits.flatMap((s) => s.staffIds))].sort(),
      };
    },

    async setSiteVisits(id, input) {
      const { st, b, uid } = await open();
      const biz = findBiz(b, id);
      if (!biz || biz.ownerId !== uid) fail('forbidden');
      if (biz!.categorySlug !== VENUE || typeof input.on !== 'boolean') fail('invalid');
      const visits = b.services.filter((s) => s.businessId === id && s.siteVisit);
      if (!input.on) {
        // Off: no visit is offered; the rows, their staff and the visits booked stay.
        visits.forEach((v) => { v.active = false; });
        await ctx.save(st);
        return;
      }
      if (!(SITE_VISIT_MINUTES as readonly number[]).includes(input.minutes)) fail('invalid');
      const ids = input.staffIds ?? [];
      if (ids.length === 0) fail('staff_required');
      if (new Set(ids).size !== ids.length || ids.some((x) => !b.staff.some((m) => m.id === x && m.businessId === id && m.active))) fail('invalid');
      for (const sec of biz!.sections) {
        const mine = ids.filter((x) => b.staff.find((m) => m.id === x)!.sectionId === sec.id);
        const v = visits.find((x) => x.sectionId === sec.id);
        if (v) Object.assign(v, { ...VISIT_NAME, durationMin: input.minutes, staffIds: mine, active: mine.length > 0 });
        else b.services.push(visitService(newId(b)('d'), id, sec.id, input.minutes, mine));
      }
      // Each staff member's own list follows their visits.
      const all = b.services.filter((s) => s.businessId === id && s.siteVisit);
      for (const m of b.staff.filter((s) => s.businessId === id)) {
        m.serviceIds = [...m.serviceIds.filter((x) => !all.some((v) => v.id === x)), ...all.filter((v) => v.staffIds.includes(m.id)).map((v) => v.id)];
      }
      await ctx.save(st);
    },

    async myBusinesses() {
      const { b, uid } = await open();
      const own = b.businesses.filter((x) => x.ownerId === uid)
        .map((x) => ({ id: x.id, nameAr: x.nameAr, nameEn: x.nameEn, status: x.status, role: 'owner' as const, staffId: null, statusNote: x.statusNote ?? '',
          categorySlug: x.categorySlug }));
      const linked = b.staff.filter((s) => s.profileId === uid && s.active && findBiz(b, s.businessId)?.ownerId !== uid)
        .map((s) => {
          const x = findBiz(b, s.businessId)!;
          // The admin's reason is the owner's: a linked staff member sees the status only (as my_businesses, 0054).
          return { id: x.id, nameAr: x.nameAr, nameEn: x.nameEn, status: x.status, role: 'staff' as const, staffId: s.id, statusNote: '', categorySlug: x.categorySlug };
        });
      const byName = (p: { nameAr: string }, q: { nameAr: string }) => p.nameAr.localeCompare(q.nameAr);
      return [...own.sort(byName), ...linked.sort(byName)];
    },

    async registerBusiness(input) {
      const { st, b, uid } = await open();
      const nameAr = cleanName(input.nameAr);
      const nameEn = (input.nameEn ?? '').trim();
      if (nameEn.length > 80) fail('too_long');
      const cr = toLatinDigits(input.crNumber ?? '').replace(/\s/g, '');
      if (!/^\d{10}$/.test(cr)) fail('bad_cr');
      const phone = optionalPhone(input.phone);
      if (!['men', 'women', 'both'].includes(input.serves)) fail('invalid');
      // A pet clinic gives its veterinary licence and serves everyone (0037); no other business may give one.
      const petClinic = input.categorySlug === PET_CLINIC;
      const vetLicence = cleanLicence(input.vetLicence) || null;
      if (petClinic && (vetLicence === null || !VET_LICENCE.test(vetLicence))) fail('invalid_licence');
      if (!petClinic && vetLicence !== null) fail('invalid');
      const serves = petClinic ? 'both' : input.serves;
      const id = newId(b)('b');
      const sections = (serves === 'both' ? ['male', 'female'] : [serves === 'men' ? 'male' : 'female'])
        .map((gender) => ({ id: newId(b)('a'), gender: gender as Gender }));
      // A venue takes bookings a year ahead unless it says otherwise (0041).
      const venue = input.categorySlug === VENUE;
      b.businesses.push({
        id, ownerId: uid, nameAr, nameEn, description: '', descriptionEn: '', district: (input.district ?? '').trim(), districtEn: '', address: (input.address ?? '').trim(),
        phone, lat: null, lng: null, categorySlug: input.categorySlug, cityId: input.cityId, serves, crNumber: cr,
        status: 'approved', hideStaffPhotos: false, closesForPrayer: true, prayerMinutes: 30, jumuahMinutes: 60,
        slotIntervalMin: 15, minNoticeMin: 30, maxDaysAhead: venue ? 365 : 60, cancelFreeHours: 2, ...HOME_DEFAULTS, ...GROUP_DEFAULTS, vetLicence, sections,
      });
      if (venue) {
        // A venue: its sessions, prices, add-ons, terms and bookings, and a supervisor per section (no services or hours).
        const sample = venueSample(id, sections, ctx.now(), newId(b), 2);
        (b.venues ??= []).push(sample.model);
        (b.venueBookings ??= []).push(...sample.bookings);
        const supervisors: Stf[] = sections.map((sec) => ({
          id: newId(b)('e'), businessId: id, sectionId: sec.id, name: sec.gender === 'male' ? 'سعد القحطاني' : 'نورة الدوسري',
          title: sec.gender === 'male' ? 'مشرف القاعة' : 'مشرفة القاعة', titleEn: 'Hall supervisor', phone: null, gender: sec.gender, showPhoto: false, photoPath: null,
          active: true, linked: false, serviceIds: [], profileId: null, declined: false,
        }));
        b.staff.push(...supervisors);
        // Site visits (0043) on, with the first section's supervisor, their visit hours and two visits.
        const visits = siteVisitSample(id, sections, supervisors[0].id, ctx.now(), newId(b));
        b.services.push(...visits.services);
        supervisors[0].serviceIds = [visits.services[0].id];
        b.shifts.push(...visits.shifts);
        b.bookings.push(...visits.bookings);
        await ctx.save(st);
        return id;
      }
      const sample = buildSample(input.categorySlug, id, sections, ctx.now(), newId(b));
      b.services.push(...sample.services);
      b.staff.push(...sample.staff);
      b.shifts.push(...sample.shifts);
      b.bookings.push(...sample.bookings);
      if (sample.records.length) b.petRecords = [...(b.petRecords ?? []), ...sample.records];
      await ctx.save(st);
      return id;
    },

    async getSettings(id) {
      const { b, uid } = await open();
      return publicSettings(member(b, id, uid).biz);
    },

    async updateSettings(id, patch) {
      const { st, b, uid } = await open();
      const biz = owned(b, id, uid);
      if (biz.status === 'closed') fail('forbidden'); // as the guard: a closed business cannot be edited
      const next = { ...HOME_DEFAULTS, ...GROUP_DEFAULTS, ...biz, ...patch };
      if (!isInt(next.prayerMinutes, 10, 60) || !isInt(next.jumuahMinutes, 30, 120) || !SLOT_INTERVALS.includes(next.slotIntervalMin)
        || !isInt(next.minNoticeMin, 0) || !isInt(next.maxDaysAhead, 1) || !isInt(next.cancelFreeHours, 0)) fail('invalid');
      if (!isInt(next.homeRadiusKm, 1, 50) || !inRange(next.homeFee, 0, 500) || !isInt(next.homeTravelMin, 0, 120)) fail('invalid');
      if (next.homeVisits && !HOME_VISIT_CATEGORIES.includes(next.categorySlug)) fail('invalid'); // barbers and event services only
      if (typeof next.groupBookings !== 'boolean' || (next.groupBookings && next.categorySlug !== GROUP_CATEGORY)) fail('invalid');
      next.homeFee = Math.round(next.homeFee * 100) / 100;
      if ('phone' in patch) next.phone = optionalPhone(patch.phone);
      // The Arabic name and CR: checked as at sign-up, then locked once approved or suspended (the database's order).
      if ('nameAr' in patch) next.nameAr = cleanName(patch.nameAr as string);
      if ('crNumber' in patch) {
        next.crNumber = toLatinDigits(patch.crNumber ?? '').replace(/\s/g, '');
        if (!/^\d{10}$/.test(next.crNumber)) fail('bad_cr');
      }
      const locked = identityLocked(biz.status);
      if (locked && (next.nameAr !== biz.nameAr || next.crNumber !== biz.crNumber)) fail('forbidden');
      // The licence: checked as at sign-up, then locked once approved or suspended (the database's order).
      if ('vetLicence' in patch) {
        const licence = cleanLicence(patch.vetLicence) || null;
        if (biz.categorySlug === PET_CLINIC && (licence === null || !VET_LICENCE.test(licence))) fail('invalid_licence');
        if (biz.categorySlug !== PET_CLINIC && licence !== null) fail('invalid');
        if (licence !== (biz.vetLicence ?? null) && locked) fail('forbidden');
        next.vetLicence = licence;
      }
      Object.assign(biz, next);
      await ctx.save(st);
      return publicSettings(biz);
    },

    async closingSummary(id) {
      const { b, uid } = await open();
      owned(b, id, uid);
      return closing(b, id);
    },

    async closeBusiness(id) {
      const { st, b, uid } = await open();
      const biz = owned(b, id, uid);
      if (biz.status === 'closed') fail('invalid_transition');
      // As close_business: the count first (a group once, hall bookings too), then closed for good and the upcoming ones cancelled.
      const cancelled = closing(b, id).upcoming;
      const at = ctx.now().toISOString();
      biz.status = 'closed';
      biz.statusNote = '';
      biz.statusChangedAt = at;
      const now = ctx.now().getTime();
      for (const k of [...b.bookings.filter((x) => x.businessId === id), ...(b.venueBookings ?? []).filter((x) => x.businessId === id)]) {
        if (CLOSABLE.includes(k.status) && Date.parse(k.start) > now) { k.status = 'cancelled_by_business'; k.cancelledAt = at; }
      }
      await ctx.save(st);
      return cancelled;
    },

    async resubmit(id) {
      const { st, b, uid } = await open();
      const biz = owned(b, id, uid);
      if (biz.status !== 'rejected') fail('invalid');
      // The reason stays for the admin (0050); the stamp says it was sent back.
      biz.status = 'pending';
      biz.statusChangedAt = ctx.now().toISOString();
      await ctx.save(st);
    },

    async listServices(id) {
      const { b, uid } = await open();
      member(b, id, uid);
      // A venue's site visits are never listed (0043).
      return b.services.filter((s) => s.businessId === id && !s.siteVisit).map(publicService);
    },

    async saveService(businessId, input) {
      const { st, b, uid } = await open();
      const biz = owned(b, businessId, uid);
      sectionOf(biz, input.sectionId);
      const nameAr = cleanName(input.nameAr);
      if (!isInt(input.durationMin, 5, 720) || !isInt(input.bufferMin, 0, 120) || !(Number.isFinite(input.price) && input.price >= 0)) fail('invalid');
      validateServiceStaff(b, businessId, input.sectionId, input.staffIds);
      const saved = input.id ? b.services.find((s) => s.id === input.id && s.businessId === businessId) : undefined;
      if (saved?.siteVisit) fail('forbidden'); // only setSiteVisits changes a visit (0043)
      // Size prices (pet clinics only): left out keeps what is saved; with them the price is the lowest (0037).
      if (input.sizePrices !== undefined && input.sizePrices !== null) {
        if (biz.categorySlug !== PET_CLINIC || !validSizePrices(input.sizePrices)) fail('invalid');
      }
      const sizePrices = input.sizePrices === undefined ? saved?.sizePrices ?? null : input.sizePrices;
      const fields = {
        sectionId: input.sectionId, nameAr, nameEn: (input.nameEn ?? '').trim(), durationMin: input.durationMin, bufferMin: input.bufferMin,
        price: sizePrices ? Math.min(sizePrices.small, sizePrices.medium, sizePrices.large) : Math.round(input.price * 100) / 100,
        // A spa's services always ask for same-gender staff, a pet clinic's never (the database's rule).
        sameGenderStaff: biz.categorySlug === 'spa' ? true : biz.categorySlug === PET_CLINIC ? false : input.sameGenderStaff,
        throughPrayer: input.throughPrayer, needsRoom: input.needsRoom, staffIds: [...new Set(input.staffIds)],
        sizePrices: sizePrices ? { small: sizePrices.small, medium: sizePrices.medium, large: sizePrices.large } : null,
      };
      let svc: Svc;
      if (input.id) {
        svc = b.services.find((s) => s.id === input.id && s.businessId === businessId) ?? fail('not_found');
        if (svc.sectionId !== input.sectionId) fail('forbidden');
        Object.assign(svc, fields, { homeVisit: input.homeVisit ?? svc.homeVisit ?? false });
      } else {
        refuseClosed(biz);
        svc = { ...fields, homeVisit: input.homeVisit ?? false, id: newId(b)('d'), businessId, active: true };
        b.services.push(svc);
      }
      for (const m of b.staff.filter((s) => s.businessId === businessId)) {
        m.serviceIds = m.serviceIds.filter((x) => x !== svc.id);
        if (svc.staffIds.includes(m.id)) m.serviceIds.push(svc.id);
      }
      await ctx.save(st);
      return publicService(svc);
    },

    async setServiceActive(serviceId, active) {
      const { st, b, uid } = await open();
      const svc = b.services.find((s) => s.id === serviceId) ?? fail('not_found');
      owned(b, svc.businessId, uid);
      if (svc.siteVisit) fail('forbidden');
      svc.active = active;
      await ctx.save(st);
    },

    async deleteService(serviceId) {
      const { st, b, uid } = await open();
      const svc = b.services.find((s) => s.id === serviceId) ?? fail('not_found');
      owned(b, svc.businessId, uid);
      if (svc.siteVisit) fail('forbidden');
      refuseIfBooked(b, (k) => k.serviceId === serviceId);
      if ((b.packages ?? []).some((p) => p.serviceId === serviceId)) fail('in_use');
      b.services = b.services.filter((s) => s.id !== serviceId);
      b.staff.forEach((m) => { m.serviceIds = m.serviceIds.filter((x) => x !== serviceId); });
      await ctx.save(st);
    },

    async listStaff(id) {
      const { b, uid } = await open();
      const { owner } = member(b, id, uid);
      return b.staff.filter((s) => s.businessId === id && (owner || s.profileId === uid)).map(publicStaff);
    },

    async saveStaff(businessId, input) {
      const { st, b, uid } = await open();
      const biz = owned(b, businessId, uid);
      const section = sectionOf(biz, input.sectionId);
      const name = cleanName(input.name);
      const phone = optionalPhone(input.phone);
      // A pet clinic keeps the gender it gives a staff member; elsewhere it is the section's.
      const clinicGender = biz.categorySlug === PET_CLINIC && (input.gender === 'male' || input.gender === 'female') ? input.gender : null;
      // A site visit's link is left as it is (0043): set only through setSiteVisits, never sent or dropped by the editor.
      const isVisit = (sid: string) => b.services.some((x) => x.id === sid && x.siteVisit);
      const asked = [...new Set(input.serviceIds)].filter((sid) => !isVisit(sid));
      for (const id of asked) {
        const s = b.services.find((x) => x.id === id);
        if (!s || s.businessId !== businessId || s.sectionId !== input.sectionId) fail('invalid');
      }
      let m: Stf;
      if (input.id) {
        m = b.staff.find((s) => s.id === input.id && s.businessId === businessId) ?? fail('not_found');
        if (m.sectionId !== input.sectionId) fail('forbidden');
        if (input.showPhoto && !m.showPhoto && m.profileId !== null && m.profileId !== uid) fail('photo_consent');
        if (phone !== m.phone) m.declined = false;
        Object.assign(m, { name, title: (input.title ?? '').trim(), ...(input.titleEn === undefined ? null : { titleEn: input.titleEn.trim() }), phone, showPhoto: input.showPhoto, serviceIds: [...asked, ...m.serviceIds.filter(isVisit)] });
        if (clinicGender) m.gender = clinicGender;
      } else {
        refuseClosed(biz);
        m = {
          id: newId(b)('e'), businessId, sectionId: input.sectionId, name, title: (input.title ?? '').trim(), titleEn: (input.titleEn ?? '').trim(), phone, gender: clinicGender ?? section.gender,
          showPhoto: input.showPhoto, photoPath: null, active: true, linked: false, serviceIds: asked,
          profileId: null, declined: false,
        };
        b.staff.push(m);
      }
      for (const s of b.services.filter((x) => x.businessId === businessId && !x.siteVisit)) {
        s.staffIds = s.staffIds.filter((x) => x !== m.id);
        if (m.serviceIds.includes(s.id)) s.staffIds.push(m.id);
      }
      await ctx.save(st);
      return publicStaff(m);
    },

    async setStaffActive(staffId, active) {
      const { st, b, uid } = await open();
      staffOf(b, staffId, uid).active = active;
      await ctx.save(st);
    },

    async deleteStaff(staffId) {
      const { st, b, uid } = await open();
      staffOf(b, staffId, uid);
      refuseIfBooked(b, (k) => k.staffId === staffId);
      b.staff = b.staff.filter((s) => s.id !== staffId);
      b.shifts = b.shifts.filter((s) => s.staffId !== staffId);
      b.overrides = b.overrides.filter((s) => s.staffId !== staffId);
      b.timeOff = b.timeOff.filter((s) => s.staffId !== staffId);
      b.services.forEach((s) => { s.staffIds = s.staffIds.filter((x) => x !== staffId); });
      await ctx.save(st);
    },

    async listRooms(id) {
      const { b, uid } = await open();
      member(b, id, uid);
      return b.rooms.filter((r) => r.businessId === id).map(publicRoom);
    },

    async saveRoom(businessId, input) {
      const { st, b, uid } = await open();
      const biz = owned(b, businessId, uid);
      sectionOf(biz, input.sectionId);
      const name = cleanName(input.name);
      let room: Rm;
      if (input.id) {
        room = b.rooms.find((r) => r.id === input.id && r.businessId === businessId) ?? fail('not_found');
        if (room.sectionId !== input.sectionId) fail('forbidden');
        room.name = name;
      } else {
        room = { id: newId(b)('r'), businessId, sectionId: input.sectionId, name, active: true };
        b.rooms.push(room);
      }
      await ctx.save(st);
      return publicRoom(room);
    },

    async setRoomActive(roomId, active) {
      const { st, b, uid } = await open();
      const room = b.rooms.find((r) => r.id === roomId) ?? fail('not_found');
      owned(b, room.businessId, uid);
      room.active = active;
      await ctx.save(st);
    },

    async deleteRoom(roomId) {
      const { st, b, uid } = await open();
      const room = b.rooms.find((r) => r.id === roomId) ?? fail('not_found');
      owned(b, room.businessId, uid);
      refuseIfBooked(b, (k) => k.roomId === roomId);
      b.rooms = b.rooms.filter((r) => r.id !== roomId);
      await ctx.save(st);
    },

    async listShifts(id) {
      const { b, uid } = await open();
      member(b, id, uid);
      const ids = new Set(b.staff.filter((s) => s.businessId === id).map((s) => s.id));
      return copy(b.shifts.filter((s) => ids.has(s.staffId)));
    },

    async setShifts(staffId, schedule, rows) {
      const { st, b, uid } = await open();
      staffOf(b, staffId, uid);
      if (schedule !== 'regular' && schedule !== 'ramadan') fail('invalid');
      for (const r of rows) {
        if (!isInt(r.weekday, 0, 6) || !isWallTime(r.start) || !isWallTime(r.end) || r.start === r.end) fail('invalid');
      }
      if (shiftsOverlap(rows)) fail('shift_overlap');
      b.shifts = [
        ...b.shifts.filter((s) => !(s.staffId === staffId && s.schedule === schedule)),
        ...rows.map((r) => ({ staffId, schedule, weekday: r.weekday, start: r.start, end: r.end })),
      ];
      await ctx.save(st);
    },

    async listOverrides(id, fromDay, toDay) {
      const { b, uid } = await open();
      member(b, id, uid);
      const ids = new Set(b.staff.filter((s) => s.businessId === id).map((s) => s.id));
      return copy(b.overrides.filter((o) => ids.has(o.staffId) && o.day >= fromDay && o.day <= toDay)
        .sort((p, q) => p.day.localeCompare(q.day) || p.start.localeCompare(q.start)));
    },

    async addOverride(o) {
      const { st, b, uid } = await open();
      staffOf(b, o.staffId, uid);
      if (!isDay(o.day) || !isWallTime(o.start) || !isWallTime(o.end) || o.start === o.end) fail('invalid');
      b.overrides.push({ ...o, id: newId(b)('o') });
      await ctx.save(st);
    },

    async deleteOverride(id) {
      const { st, b, uid } = await open();
      const o = b.overrides.find((x) => x.id === id) ?? fail('not_found');
      staffOf(b, o.staffId, uid);
      b.overrides = b.overrides.filter((x) => x.id !== id);
      await ctx.save(st);
    },

    async listTimeOff(id, from, to) {
      const { b, uid } = await open();
      const { owner, mine } = member(b, id, uid);
      const f = Date.parse(from);
      const t = Date.parse(to);
      return b.timeOff.filter((x) => x.businessId === id && (owner || x.staffId === null || x.staffId === mine?.id)
        && Date.parse(x.startsAt) < t && Date.parse(x.endsAt) > f)
        .sort((p, q) => p.startsAt.localeCompare(q.startsAt))
        .map(({ businessId: _b, ...x }) => copy(x));
    },

    async addTimeOff(businessId, t) {
      const { st, b, uid } = await open();
      owned(b, businessId, uid);
      if (t.staffId !== null && !b.staff.some((s) => s.id === t.staffId && s.businessId === businessId)) fail('invalid');
      const s = Date.parse(t.startsAt);
      const e = Date.parse(t.endsAt);
      if (Number.isNaN(s) || Number.isNaN(e) || e <= s) fail('invalid');
      b.timeOff.push({ id: newId(b)('t'), businessId, staffId: t.staffId, startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString(), reason: t.reason ?? '' });
      await ctx.save(st);
    },

    async deleteTimeOff(id) {
      const { st, b, uid } = await open();
      const x = b.timeOff.find((y) => y.id === id) ?? fail('not_found');
      owned(b, x.businessId, uid);
      b.timeOff = b.timeOff.filter((y) => y.id !== id);
      await ctx.save(st);
    },

    async bookings(id, from, to, opts = {}) {
      const { b, uid } = await open();
      const { owner, mine } = member(b, id, uid);
      const f = Date.parse(from);
      const t = Date.parse(to);
      if (Number.isNaN(f) || Number.isNaN(t) || t <= f || t - f > MAX_RANGE) fail('invalid');
      return b.bookings
        .filter((k) => k.businessId === id && Date.parse(k.start) < t && Date.parse(k.end) > f
          && (!opts.staffId || k.staffId === opts.staffId)
          && (opts.includeCancelled || !k.status.startsWith('cancelled')))
        .sort((p, q) => p.start.localeCompare(q.start) || p.id.localeCompare(q.id))
        .map((k) => toBooking(b, k, owner || k.staffId === mine?.id));
    },

    async addWalkIn(input) {
      const { st, b, uid } = await open();
      const sv = b.services.find((s) => s.id === input.serviceId) ?? fail('unavailable');
      const m = b.staff.find((s) => s.id === input.staffId);
      const biz = findBiz(b, sv.businessId)!;
      const allowed = biz.ownerId === uid || (m !== undefined && m.businessId === sv.businessId && m.profileId === uid && m.active);
      if (!allowed) fail('forbidden');
      if (!m || !sv.active || sv.siteVisit || !m.active || m.businessId !== sv.businessId || biz.status !== 'approved') fail('unavailable');
      const staff = m as Stf;
      const name = (input.name ?? '').trim();
      if (name.length > 80) fail('too_long');
      const phone = optionalPhone(input.phone);
      if (staff.sectionId !== sv.sectionId) fail('gender_section');
      const gender = sectionOf(biz, sv.sectionId).gender;
      if (sv.sameGenderStaff && biz.categorySlug !== PET_CLINIC && staff.gender !== gender) fail('gender_staff');
      if (!sv.staffIds.includes(staff.id)) fail('staff_cannot');
      const s = input.start ? Date.parse(input.start) : ctx.now().getTime();
      if (Number.isNaN(s)) fail('invalid');
      let price = sv.price;
      if (input.size !== undefined) {
        const prices = sv.sizePrices ?? fail('invalid');
        if (!PET_SIZES.includes(input.size)) fail('invalid');
        price = prices[input.size];
      }
      const end = s + sv.durationMin * MIN;
      const busy = end + sv.bufferMin * MIN;
      if (b.bookings.some((k) => k.staffId === staff.id && ACTIVE.includes(k.status) && Date.parse(k.busyFrom ?? k.start) < busy && Date.parse(k.busyUntil) > s)) {
        fail('staff_busy');
      }
      let roomId: string | null = null;
      if (sv.needsRoom) {
        const free = b.rooms.filter((r) => r.sectionId === sv.sectionId && r.active)
          .sort((p, q) => p.name.localeCompare(q.name) || p.id.localeCompare(q.id))
          .find((r) => !b.bookings.some((k) => k.roomId === r.id && ACTIVE.includes(k.status) && Date.parse(k.busyFrom ?? k.start) < busy && Date.parse(k.busyUntil) > s));
        roomId = free?.id ?? fail('no_room');
      }
      const id = newId(b)('f');
      b.bookings.push({
        id, businessId: sv.businessId, serviceId: sv.id, staffId: staff.id, roomId, start: new Date(s).toISOString(),
        end: new Date(end).toISOString(), busyUntil: new Date(busy).toISOString(), status: 'confirmed', source: 'walk_in',
        personName: name, personPhone: phone, personGender: gender, notes: '', price, lateCancel: false,
      });
      await ctx.save(st);
      return id;
    },

    async setStatus(bookingId, status) {
      const { st, b, uid } = await open();
      const k = b.bookings.find((x) => x.id === bookingId) ?? fail('not_found');
      const biz = findBiz(b, k.businessId)!;
      const manager = biz.ownerId === uid || b.staff.some((s) => s.id === k.staffId && s.profileId === uid && s.active);
      if (!manager) fail('forbidden');
      const now = ctx.now().getTime();
      const start = Date.parse(k.start);
      if ((k.status === 'completed' || k.status === 'no_show') && (status === 'completed' || status === 'no_show') && status !== k.status) {
        if (now > start + CORRECTION_MS) fail('too_late');
      } else if (k.status !== 'confirmed') {
        fail('invalid_transition');
      } else if (status !== 'cancelled_by_business' && now < start) {
        fail('too_early');
      } else if (status === 'cancelled_by_business' && k.source === 'app' && now >= Date.parse(k.end)) {
        fail('too_late'); // as set_booking_status since 0042: an app booking that has ended (a walk-in stays removable)
      }
      const before = k.status;
      k.status = status;
      if (status === 'cancelled_by_business') k.cancelledAt = new Date(now).toISOString();
      applyPackageUse(b, k, before);
      // A group is one booking: the owner's cancel reaches every person still to come; a staff member's only their own people.
      if (status === 'cancelled_by_business' && k.groupId) {
        for (const g of b.bookings) {
          if (g.groupId === k.groupId && g.status === 'confirmed' && Date.parse(g.start) > now && (biz.ownerId === uid || g.staffId === k.staffId)) { g.status = status; g.cancelledAt = k.cancelledAt; }
        }
      }
      await ctx.save(st);
    },

    async reviews(id, offset = 0) {
      const { st, b, uid } = await open();
      member(b, id, uid);
      const all = ensureReviews(st);
      if (!all.some((r) => r.businessId === id) && findBiz(b, id)) {
        // A business registered in demo gets two sample reviews so its screen is not empty.
        const at = ctx.now().getTime();
        for (const [n, author, rating, body] of [[1, 'ريم', 5, 'تجربة رائعة، شكرًا لكم.'], [2, 'عبدالله', 4, 'خدمة جيدة وسأعود.']] as const) {
          all.push({ id: newId(b)('r'), bookingId: null, businessId: id, authorId: null, author, rating, body, serviceNameAr: '', serviceNameEn: '',
            reply: null, repliedAt: null, hidden: false, createdAt: new Date(at - n * 86_400_000).toISOString() });
        }
        await ctx.save(st);
      }
      return copy(sorted(all.filter((r) => r.businessId === id)).slice(offset, offset + 50).map(toOwnerReview));
    },

    async replyToReview(reviewId, reply) {
      const { st, b, uid } = await open();
      const r = ensureReviews(st).find((x) => x.id === reviewId) ?? fail('not_found');
      owned(b, r.businessId, uid);
      const text = (reply ?? '').trim();
      if (!text) fail('invalid');
      if (text.length > 500) fail('too_long');
      if (!reviewTextOk(text)) fail('bad_words');
      if (r.replyLocked) fail('reply_locked');
      Object.assign(r, { reply: text, repliedAt: ctx.now().toISOString() });
      await ctx.save(st);
    },

    async packages(id, phone) {
      const { b, uid } = await open();
      owned(b, id, uid); // owner only: clients' names and numbers (spec decision 10)
      const want = phone ? normalizeSaPhone(phone) : null;
      return copy((b.packages ?? []).filter((p) => p.businessId === id && (!want || p.phone === want))
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt)).map((p) => toClientPackage(b, p)));
    },

    async savePackage(id, input) {
      const { st, b, uid } = await open();
      const biz = owned(b, id, uid);
      const phone = normalizeSaPhone(input.phone ?? '');
      if (!phone) fail('invalid_phone');
      if (!b.services.some((s) => s.id === input.serviceId && s.businessId === id && !s.siteVisit)) fail('invalid');
      if (!Number.isInteger(input.sessions) || input.sessions < 1 || input.sessions > 50) fail('invalid');
      if (input.expiresOn && input.expiresOn < riyadhDay(ctx.now())) fail('invalid');
      const note = (input.note ?? '').trim();
      if (note.length > 200) fail('too_long');
      refuseClosed(biz);
      const pkg: StoredPackage = { id: newId(b)('p'), businessId: id, phone, personName: (input.name ?? '').trim().slice(0, 80), serviceId: input.serviceId,
        sessionsTotal: input.sessions, sessionsUsed: 0, expiresOn: input.expiresOn ?? null, note, createdAt: ctx.now().toISOString(), closedAt: null, uses: [] };
      (b.packages ??= []).push(pkg);
      await ctx.save(st);
      return pkg.id;
    },

    async closePackage(pkgId) {
      const { st, b, uid } = await open();
      const p = (b.packages ?? []).find((x) => x.id === pkgId) ?? fail('not_found');
      owned(b, p.businessId, uid);
      p.closedAt ??= ctx.now().toISOString();
      await ctx.save(st);
    },

    async clients(id, search, offset = 0) {
      const { b, uid } = await open();
      owned(b, id, uid);
      const now = ctx.now().getTime();
      // The bookings that count and the venue's hall bookings (every status), by number, as business_clients (0055).
      type Row = { name: string; start: string; createdAt: string; status: BookingStatus; isVisit: boolean };
      const groups = new Map<string, Row[]>();
      const add = (phone: string, row: Row) => groups.set(phone, [...(groups.get(phone) ?? []), row]);
      for (const k of b.bookings) {
        if (k.businessId !== id || !k.personPhone || isGuest(k)) continue;
        // A pet's client is its owner, under the name on their profile (as business_clients).
        add(k.personPhone, { name: k.pet ? k.bookerName || k.personName : k.personName, start: k.start, createdAt: '', status: k.status,
          isVisit: b.services.find((s) => s.id === k.serviceId)?.siteVisit === true });
      }
      for (const v of b.venueBookings ?? []) {
        if (v.businessId !== id || !v.personPhone) continue;
        add(v.personPhone, { name: v.personName, start: v.start, createdAt: v.createdAt, status: v.status, isVisit: false });
      }
      const q = (search ?? '').trim();
      const digits = toLatinDigits(q).replace(/\D/g, '');
      const rows: BizClient[] = [...groups.entries()].map(([phone, ks]) => {
        // the latest-starting row of either kind names them
        const latest = [...ks].sort((p, r) => r.start.localeCompare(p.start) || r.createdAt.localeCompare(p.createdAt))[0];
        const done = ks.filter((k) => k.status === 'completed').map((k) => k.start).sort();
        return {
          phone, name: latest.name, visits: done.length, noShows: ks.filter((k) => k.status === 'no_show').length,
          upcoming: ks.filter((k) => k.status === 'confirmed' && Date.parse(k.start) > now).length,
          lastVisit: done.length ? done[done.length - 1] : null,
          note: b.notes.find((n) => n.businessId === id && n.phone === phone)?.note ?? '',
          // every row a site visit: a hall row never is (as business_clients, 0055)
          visitor: ks.every((k) => k.isVisit),
        };
      }).filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || (digits !== '' && c.phone.includes(digits)));
      rows.sort((p, r) => (p.lastVisit === r.lastVisit ? 0 : p.lastVisit === null ? 1 : r.lastVisit === null ? -1 : r.lastVisit.localeCompare(p.lastVisit))
        || p.name.localeCompare(r.name) || p.phone.localeCompare(r.phone));
      return rows.slice(Math.max(0, offset), Math.max(0, offset) + 50);
    },

    async clientHistory(id, phone) {
      const { b, uid } = await open();
      owned(b, id, uid);
      const p = normalizeSaPhone(phone);
      return b.bookings.filter((k) => k.businessId === id && p !== null && k.personPhone === p && !isGuest(k))
        .sort((x, y) => y.start.localeCompare(x.start) || x.id.localeCompare(y.id))
        .map((k) => toBooking(b, k, true, true));
    },

    async setClientNote(id, phone, note) {
      const { st, b, uid } = await open();
      owned(b, id, uid);
      if ((note ?? '').length > 1000) fail('too_long');
      const p = normalizeSaPhone(phone);
      // a number with a booking or a hall booking there (0055)
      if (!p || !(b.bookings.some((k) => k.businessId === id && k.personPhone === p)
        || (b.venueBookings ?? []).some((k) => k.businessId === id && k.personPhone === p))) fail('not_found');
      const existing = b.notes.find((n) => n.businessId === id && n.phone === p);
      if (existing) existing.note = note ?? '';
      else b.notes.push({ businessId: id, phone: p as string, note: note ?? '' });
      await ctx.save(st);
    },

    async myInvites() {
      const { b, phone } = await open();
      return invitesFor(b, phone)
        .map((s) => { const x = findBiz(b, s.businessId)!; return { staffId: s.id, businessId: x.id, businessNameAr: x.nameAr, businessNameEn: x.nameEn, staffName: s.name }; })
        .sort((p, q) => p.businessNameAr.localeCompare(q.businessNameAr) || p.staffName.localeCompare(q.staffName));
    },

    async answerInvite(staffId, accept) {
      const { st, b, uid, phone } = await open();
      const m = invitesFor(b, phone).find((s) => s.id === staffId) ?? fail('not_found');
      if (accept) m.profileId = uid;
      else m.declined = true;
      await ctx.save(st);
    },

    async leaveStaff(staffId) {
      const { st, b, uid } = await open();
      const m = b.staff.find((s) => s.id === staffId && s.profileId === uid) ?? fail('not_found');
      m.profileId = null;
      m.declined = true;
      await ctx.save(st);
    },

    async setMyPhotoVisible(staffId, visible) {
      const { st, b, uid } = await open();
      const m = b.staff.find((s) => s.id === staffId && s.profileId === uid) ?? fail('not_found');
      m.showPhoto = visible;
      await ctx.save(st);
    },

    // Demo keeps the local image uri as the path; photoUrls returns it unchanged.
    async listPhotos(id) {
      const { b, uid } = await open();
      member(b, id, uid);
      return (b.photos ?? []).filter((p) => p.businessId === id).sort((p, q) => p.sortOrder - q.sortOrder)
        .map((p) => ({ id: p.id, path: p.path }));
    },

    async addPhoto(id, localUri) {
      const { st, b, uid } = await open();
      owned(b, id, uid);
      b.photos ??= [];
      const mine = b.photos.filter((p) => p.businessId === id);
      if (mine.length >= 6) fail('too_many_photos');
      const photo = { id: newId(b)('p'), businessId: id, path: localUri, sortOrder: mine.length };
      b.photos.push(photo);
      await ctx.save(st);
      return { id: photo.id, path: photo.path };
    },

    async deletePhoto(photoId) {
      const { st, b, uid } = await open();
      const p = (b.photos ?? []).find((x) => x.id === photoId) ?? fail('not_found');
      owned(b, p.businessId, uid);
      b.photos = (b.photos ?? []).filter((x) => x.id !== photoId);
      await ctx.save(st);
    },

    async setStaffPhoto(staffId, localUri) {
      const { st, b, uid } = await open();
      staffOf(b, staffId, uid).photoPath = localUri;
      await ctx.save(st);
    },

    async clinicPetRecords(businessId, petId) {
      const { b, uid } = await open();
      const biz = clinicOf(b, businessId, uid);
      const now = ctx.now();
      const all = petBookings(b, businessId, petId).some((k) => !cancelledBefore(k));
      const rows = (b.petRecords ?? []).filter((r) => r.petId === petId && (all || r.businessId === businessId));
      return copy(sortRecords(rows.map((r) => toPetRecord(r, r.businessId === businessId && correctable(r, now),
        r.businessId === businessId ? { nameAr: biz.nameAr, nameEn: biz.nameEn } : findBiz(b, r.businessId ?? '')))));
    },

    async saveClinicRecord(businessId, petId, input) {
      const { st, b, uid } = await open();
      const now = ctx.now();
      const today = riyadhDay(now);
      const problem = recordProblem(input, today);
      if (problem) fail(problem);
      const biz = clinicOf(b, businessId, uid);
      const list = (b.petRecords ??= []);
      let id = input.id;
      if (id) {
        const r = list.find((x) => x.id === id && x.petId === petId) ?? fail('not_found');
        if (r.businessId !== businessId) fail('forbidden'); // the owner's or another clinic's
        if (!correctable(r, now)) fail('too_late');
      } else {
        // After a visit: a completed booking, or a confirmed one from its day on (Riyadh).
        const visited = petBookings(b, businessId, petId).some((k) => k.status === 'completed'
          || (k.status === 'confirmed' && riyadhDay(new Date(k.start)) <= today));
        if (!visited) fail('no_visit');
        if (list.filter((x) => x.petId === petId).length >= RECORD_LIMITS.maxPerPet) fail('too_many_records');
        id = newId(b)('r');
      }
      writeRecord(list, input, { id, petId, businessId, clinicNameAr: biz.nameAr, clinicNameEn: biz.nameEn }, now);
      await ctx.save(st);
      return id;
    },
  };
  return api;
}
