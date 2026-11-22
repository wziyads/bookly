import AsyncStorage from '@react-native-async-storage/async-storage';

import { AppError, toAppError } from '@/lib/errors';
import { matchesName } from '@/lib/arabicSearch';
import { addDays, riyadhDay } from '@/lib/dates';
import { distanceKm, isLatLng } from '@/lib/geo';
import { firstName } from '@/lib/names';
import { normalizeSaPhone } from '@/lib/phone';

import { PUSH_TOKEN, type Backend } from '../backend';
import type {
  BookingInput, BusinessDetail, BusinessSummary, MyBooking, Profile, SearchFilters, Session,
} from '../types';
import {
  endOf, eligibleStaff, findService, homeTravel, leastBusy, overlaps, personKey, slotsFor, startProblem, type StoredBooking,
} from './rules';
import { createDemoAdmin, customerCategories, customerCities, hiddenSeedIds, type AdminState } from './admin';
import { createDemoBiz, type BizState } from './biz';
import { ensureReviews, summaries, toReview, visibleFor, type StoredReview } from './reviews';
import { BUSINESSES, DEMO_HOME } from './seed';

const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const isDay = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const validDay = (d: unknown) => { if (!isDay(d)) throw new AppError('invalid'); };

const KEY = 'demo-state';
const CODE = '123456';
const USER_ID = '00000000-0000-4000-8000-f00000000001';
const BOOKING_LIMIT = 3;
const MIN = 60_000;
const ADDRESS_MAX = 300;

interface Storage { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> }
interface State {
  session: Session | null; profile: Profile | null; bookings: StoredBooking[]; biz?: BizState; admin?: AdminState;
  pushTokens?: { token: string; platform: 'ios' | 'android'; userId: string }[];
  reviews?: StoredReview[];
}

const summary = (b: BusinessDetail): BusinessSummary => ({
  id: b.id, nameAr: b.nameAr, nameEn: b.nameEn, categorySlug: b.categorySlug, cityId: b.cityId, district: b.district,
  serves: b.serves, minPrice: b.minPrice, hasFemaleStaff: b.hasFemaleStaff, coverPath: b.photos[0] ?? null,
});

/** `admin: false` makes the demo user an ordinary customer (the default demo user is also an admin). */
export function createDemoBackend(opts: { now?: () => Date; storage?: Storage; admin?: boolean } = {}): Backend {
  const now = opts.now ?? (() => new Date());
  const isAdmin = opts.admin ?? true;
  const storage = opts.storage ?? AsyncStorage;
  let loaded: Promise<State> | null = null;
  const listeners = new Set<(s: Session | null) => void>();

  const load = (): Promise<State> => (loaded ??= storage.getItem(KEY).then((raw) => {
    try {
      const p = raw ? (JSON.parse(raw) as Partial<State>) : {};
      return { session: p.session ?? null, profile: p.profile ?? null, bookings: p.bookings ?? [], biz: p.biz, admin: p.admin, pushTokens: p.pushTokens, reviews: p.reviews };
    } catch {
      return { session: null, profile: null, bookings: [] };
    }
  }, () => ({ session: null, profile: null, bookings: [] })));
  const save = async (s: State) => {
    try { await storage.setItem(KEY, JSON.stringify(s)); } catch { throw new AppError('unknown'); }
  };
  const setSession = async (st: State, s: Session | null) => {
    st.session = s;
    await save(st);
    listeners.forEach((cb) => { try { cb(s); } catch { /* a listener must not break auth */ } });
  };
  const need = async (): Promise<{ st: State; session: Session }> => {
    const st = await load();
    if (!st.session) throw new AppError('auth_required');
    return { st, session: st.session };
  };
  const profileOf = (st: State): Profile => {
    if (!st.profile) throw new AppError('auth_required');
    return { ...st.profile, isAdmin };
  };

  // Demo has no "completed" step: a confirmed visit that has ended counts, for 30 days.
  const reviewable = (st: State, uid: string) => st.bookings.filter((b) => b.userId === uid && b.status === 'confirmed'
    && Date.parse(b.end) <= now().getTime() && Date.parse(b.end) >= now().getTime() - 30 * 86_400_000
    && !(st.reviews ?? []).some((r) => r.bookingId === b.id));

  const toMine = (b: StoredBooking): MyBooking => {
    const business = BUSINESSES.find((x) => x.id === b.businessId)!;
    const service = business.services.find((x) => x.id === b.serviceId)!;
    return {
      id: b.id, businessId: business.id, businessNameAr: business.nameAr, businessNameEn: business.nameEn,
      businessPhone: business.phone, district: business.district, cancelFreeHours: business.cancelFreeHours,
      serviceNameAr: service.nameAr, serviceNameEn: service.nameEn,
      staffName: business.staff.find((m) => m.id === b.staffId)?.name ?? '',
      start: b.start, end: b.end, price: b.price, status: b.status, forSelf: b.forSelf, personName: b.personName,
      lateCancel: now().getTime() >= Date.parse(b.start) - business.cancelFreeHours * 3_600_000, notes: b.notes,
      atHome: b.atHome ?? false, travelFee: b.travelFee ?? 0, homeAddress: b.home?.address ?? null,
    };
  };

  const biz = createDemoBiz({ now, need, save: (st) => save(st as State) });

  const admin = createDemoAdmin({ now, load, need, save: (st) => save(st as State), isAdmin });
  let sessionToken: string | null = null; // the token registered by this app session, removed on sign-out
  let self: Backend; // the object handed out, so sign-out goes through the same methods callers see

  const api: Backend = {
    mode: 'demo',
    biz,
    admin,
    getSession: async () => (await load()).session,
    onAuthChange(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    async requestCode() {},
    async verifyCode(phone, code) {
      if (code !== CODE) throw new AppError('bad_code');
      const st = await load();
      st.profile = { id: USER_ID, fullName: '', gender: null, locale: 'ar', hijriFirst: true, consentedAt: null, ...st.profile, phone, isAdmin };
      const s = { userId: USER_ID, phone };
      await setSession(st, s);
      return s;
    },
    async signOut() {
      // This device stops receiving the signed-out person's notifications.
      if (sessionToken) {
        try { await self.unregisterPushToken(sessionToken); } catch { /* signing out goes ahead */ }
        sessionToken = null;
      }
      const st = await load();
      st.biz = undefined; // business data in demo belongs to the session
      await setSession(st, null);
    },
    async getProfile() { return profileOf((await need()).st); },
    async updateProfile(patch) {
      const { st } = await need();
      st.profile = { ...profileOf(st), ...patch };
      await save(st);
      return profileOf(st);
    },
    listCities: async () => customerCities(await load()),
    listCategories: async () => customerCategories(await load()),
    async searchBusinesses(f: SearchFilters) {
      let open: Set<string> | null = null;
      if (f.day !== undefined) {
        validDay(f.day);
        if (!f.gender) throw new AppError('gender_required');
        const { bookings } = await load();
        const day = f.day;
        const gender = f.gender;
        open = new Set(BUSINESSES.filter((b) => b.services.some((sv) => sv.gender === gender
          && slotsFor({ serviceId: sv.id, day, gender }, bookings, now()).length > 0)).map((b) => b.id));
      }
      const hidden = hiddenSeedIds(await load());
      const rows = BUSINESSES.filter((b) => !hidden.has(b.id) && (!open || open.has(b.id)) && matchesName(f.query ?? '', b.nameAr, b.nameEn)
        && (!f.category || b.categorySlug === f.category)
        && (!f.cityId || b.cityId === f.cityId)
        && (!f.gender || b.serves === 'both' || b.serves === (f.gender === 'male' ? 'men' : 'women'))
        && (!f.femaleStaff || b.hasFemaleStaff)
        && (f.maxPrice === undefined || (b.minPrice !== null && b.minPrice <= f.maxPrice)));
      const offset = f.offset ?? 0;
      return copy(rows.slice(offset, offset + (f.limit ?? 20)).map(summary));
    },
    async getBusiness(id) {
      const b = BUSINESSES.find((x) => x.id === id);
      if (!b || hiddenSeedIds(await load()).has(id)) throw new AppError('not_found');
      return copy(b);
    },
    async slotsOnDate(q) { validDay(q.day); return slotsFor(q, (await load()).bookings, now()); },
    async createBooking(input: BookingInput) {
      const { st, session: { userId } } = await need();
      const profile = profileOf(st);
      const found = findService(input.serviceId);
      if (!found) throw new AppError('unavailable');
      const { business, service } = found;
      const forSelf = !input.guest;
      const personGender = input.guest ? input.guest.gender : profile.gender;
      const personName = (input.guest ? input.guest.name : profile.fullName).trim();
      if (!personName) throw new AppError('name_required');
      if (input.guest?.phone && !normalizeSaPhone(input.guest.phone)) throw new AppError('invalid_phone');

      // A home visit, checked in the database's order: offered, the business's location, the address, the customer's location.
      let travel = 0;
      let home: StoredBooking['home'];
      if (input.home) {
        const t = homeTravel(business, service);
        if (typeof t === 'string') throw new AppError(t);
        const address = (input.home.address ?? '').trim();
        if (!address) throw new AppError('address_required');
        if (address.length > ADDRESS_MAX) throw new AppError('too_long');
        const { lat, lng } = input.home;
        if (!isLatLng(lat, lng)) throw new AppError('invalid');
        if (distanceKm(business.lat as number, business.lng as number, lat, lng) > DEMO_HOME.radiusKm) throw new AppError('out_of_area');
        travel = t;
        home = { lat, lng, address };
      }

      const startMs = Date.parse(input.start);
      if (Number.isNaN(startMs)) throw new AppError('invalid');
      const problem = startProblem(service, startMs, now(), travel);
      if (problem) throw new AppError(problem);
      const endMs = startMs + service.durationMin * 60_000;

      const mine = st.bookings.filter((b) => b.userId === userId);
      const upcoming = mine.filter((b) => b.businessId === business.id && b.status === 'confirmed' && Date.parse(b.start) >= now().getTime());
      if (upcoming.length >= BOOKING_LIMIT) throw new AppError('booking_limit');
      const key = personKey({ userId, forSelf, personName });
      if (mine.some((b) => personKey(b) === key && overlaps(b, startMs, endMs))) throw new AppError('person_busy');

      if (!personGender) throw new AppError('gender_required');
      if (personGender !== service.gender) throw new AppError('gender_section');
      const doers = eligibleStaff(business, service, personGender);
      if (input.staffId) {
        const chosen = business.staff.find((m) => m.id === input.staffId);
        if (!chosen || chosen.sectionId !== service.sectionId || !chosen.serviceIds.includes(service.id)) throw new AppError('staff_cannot');
        if (service.sameGenderStaff && chosen.gender !== personGender) throw new AppError('gender_staff');
      }
      const staff = leastBusy(input.staffId ? doers.filter((m) => m.id === input.staffId) : doers, startMs, endMs, st.bookings, travel);
      if (!staff) throw new AppError('staff_busy');

      const id = `10000000-0000-4000-8000-${String(st.bookings.length + 1).padStart(12, '0')}`;
      st.bookings.push({
        id, userId, businessId: business.id, serviceId: service.id, staffId: staff.id,
        start: new Date(startMs).toISOString(), end: endOf(startMs, service), status: 'confirmed',
        forSelf, personName, personGender, price: service.price, notes: input.notes ?? '',
        busyFrom: new Date(startMs - travel * MIN).toISOString(), busyUntil: new Date(endMs + travel * MIN).toISOString(),
        atHome: home !== undefined, travelFee: home ? business.homeFee : 0, ...(home ? { home } : null),
      });
      await save(st);
      return id;
    },
    async myBookings(upcoming) {
      const { st, session: { userId } } = await need();
      const t = now().getTime();
      const rows = st.bookings.filter((b) => b.userId === userId
        && (upcoming === (b.status === 'confirmed' && Date.parse(b.start) >= t)));
      rows.sort((a, b) => (upcoming ? 1 : -1) * (Date.parse(a.start) - Date.parse(b.start)));
      return rows.map(toMine);
    },
    async nextFreeSlots(ids, gender) {
      const { bookings } = await load();
      const today = riyadhDay(now());
      const out: Record<string, string> = {};
      for (const id of ids.slice(0, 50)) {
        const b = BUSINESSES.find((x) => x.id === id);
        if (!b) continue;
        for (let d = 0; d < 7 && !out[id]; d++) {
          const day = addDays(today, d);
          const starts = b.services.filter((s) => s.gender === gender)
            .flatMap((s) => slotsFor({ serviceId: s.id, day, gender }, bookings, now()).slice(0, 1).map((x) => x.start));
          if (starts.length) out[id] = starts.sort()[0];
        }
      }
      return out;
    },
    async photoUrls(paths) { return Object.fromEntries(paths.map((p) => [p, p])); },
    async cancelBooking(id) {
      const { st, session: { userId } } = await need();
      const b = st.bookings.find((x) => x.id === id && x.userId === userId);
      if (!b) throw new AppError('not_found');
      if (b.status !== 'confirmed') throw new AppError('invalid_transition');
      if (now().getTime() >= Date.parse(b.start)) throw new AppError('too_late');
      b.status = 'cancelled_by_customer';
      await save(st);
    },
    async registerPushToken(token, platform) {
      const { st, session } = await need();
      if (!PUSH_TOKEN.test(token ?? '') || (platform !== 'ios' && platform !== 'android')) throw new AppError('invalid');
      st.pushTokens = [...(st.pushTokens ?? []).filter((x) => x.token !== token), { token, platform, userId: session.userId }];
      await save(st);
      sessionToken = token;
    },
    async businessReviews(id, offset = 0) {
      return copy(visibleFor(await load(), id).slice(offset, offset + 20).map(toReview));
    },
    reviewSummaries: async (ids) => summaries(await load(), ids),
    async reviewableBookings() {
      const { st, session } = await need();
      return reviewable(st, session.userId).map((b) => b.id);
    },
    async submitReview(bookingId, rating, body) {
      const { st, session } = await need();
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new AppError('invalid');
      const text = (body ?? '').trim();
      if (text.length > 500) throw new AppError('too_long');
      const all = ensureReviews(st);
      if (all.some((r) => r.bookingId === bookingId)) throw new AppError('already_reviewed');
      const b = reviewable(st, session.userId).find((x) => x.id === bookingId) ?? null;
      if (!b) throw new AppError('not_reviewable');
      const svc = BUSINESSES.find((x) => x.id === b.businessId)?.services.find((x) => x.id === b.serviceId);
      all.push({
        id: `41000000-0000-4000-8000-${String(all.length + 1).padStart(12, '0')}`, bookingId, businessId: b.businessId, authorId: session.userId,
        author: firstName(profileOf(st).fullName), rating, body: text, serviceNameAr: svc?.nameAr ?? '',
        serviceNameEn: svc?.nameEn ?? '', reply: null, repliedAt: null, hidden: false, createdAt: now().toISOString(),
      });
      await save(st);
    },
    async myPackages() {
      const { st, session } = await need();
      const b = st.biz;
      if (!b) return [];
      const today = riyadhDay(now());
      return copy((b.packages ?? []).filter((p) => p.phone === session.phone && !p.closedAt && p.sessionsUsed < p.sessionsTotal && (!p.expiresOn || p.expiresOn >= today))
        .map((p) => {
          const biz = b.businesses.find((x) => x.id === p.businessId);
          const s = b.services.find((x) => x.id === p.serviceId);
          return { id: p.id, businessId: p.businessId, businessNameAr: biz?.nameAr ?? '', businessNameEn: biz?.nameEn ?? '', serviceNameAr: s?.nameAr ?? '',
            serviceNameEn: s?.nameEn ?? '', sessionsTotal: p.sessionsTotal, sessionsLeft: p.sessionsTotal - p.sessionsUsed, expiresOn: p.expiresOn };
        }));
    },
    async deleteAccount() {
      const { st, session } = await need();
      if (st.biz?.businesses.some((x) => x.ownerId === session.userId)) throw new AppError('owns_business');
      // Demo keeps one person's data: it all goes.
      st.bookings = [];
      st.profile = null;
      st.biz = undefined;
      st.pushTokens = (st.pushTokens ?? []).filter((x) => x.userId !== session.userId);
      st.reviews = (st.reviews ?? []).filter((r) => r.authorId !== session.userId);
      sessionToken = null;
      await setSession(st, null);
    },
    async unregisterPushToken(token) {
      // Signed out, the device may still remove its own token (as in live mode).
      const st = await load();
      const uid = st.session?.userId ?? null;
      st.pushTokens = (st.pushTokens ?? []).filter((x) => !(x.token === token && (uid === null || x.userId === uid)));
      await save(st);
    },
  };

  // Whatever a method throws, callers only ever see an AppError.
  const guard = <T extends object>(o: T, skip: string[] = []): T => {
    const out = { ...o } as Record<string, unknown>;
    for (const [k, f] of Object.entries(o)) {
      if (typeof f !== 'function' || skip.includes(k)) continue;
      out[k] = async (...args: unknown[]) => {
        try { return await (f as (...a: unknown[]) => Promise<unknown>)(...args); } catch (e) { throw toAppError(e); }
      };
    }
    return out as T;
  };
  self = { ...guard(api, ['onAuthChange']), biz: guard(biz) };
  return self;
}
