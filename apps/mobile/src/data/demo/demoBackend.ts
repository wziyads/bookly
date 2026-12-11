import AsyncStorage from '@react-native-async-storage/async-storage';

import { AppError, toAppError } from '@/lib/errors';
import { matchesName } from '@/lib/arabicSearch';
import { districtKey } from '@/lib/district';
import { addDays, riyadhDay } from '@/lib/dates';
import { distanceKm, isLatLng } from '@/lib/geo';
import { firstName } from '@/lib/names';
import { normalizeSaPhone } from '@/lib/phone';

import { MY_BOOKINGS_PAGE, PUSH_TOKEN, type Backend } from '../backend';
import { cleanPet, PET_LIMITS, petProblem, priceFor, RECORD_LIMITS, recordProblem } from '../pets';
import {
  BUSINESS_REPORT_REASONS, isPetClinic, isVenue, REVIEW_REPORT_REASONS, type BookingInput, type BusinessDetail, type BusinessSummary, type MyBooking, type Pet, type BusinessReportReason, type Profile, type ReviewReportReason, type SearchFilters,
  type Session, type VenueBooking,
} from '../types';
import { applyVenueStatus, checkVenueBooking, currentTerms, isVenueDay, venueAvailability, withFromPrice, type VenueModel } from '../venue';
import {
  endOf, eligibleStaff, findService, groupServices, groupSlotsFor, groupStarts, homeTravel, isSiteVisit, leastBusy, offeredTo, overlaps, personKey,
  planGroup, slotsFor, staffWho, startProblem, visitProblem, type StoredBooking, type VenueCalendar,
} from './rules';
import { createDemoAdmin, customerCategories, customerCities, hiddenSeedIds, type AdminState } from './admin';
import { createDemoBiz, type BizState } from './biz';
import { businessReportsOf, ensureBusinessReports, type StoredBusinessReport } from './businessReports';
import { seedOwnerRecords, sortRecords, toPetRecord, writeRecord, type StoredPetRecord } from './petRecords';
import { reviewTextOk } from './reviewWords';
import { ensureReports, ensureReviews, isBlocked, reportsOf, summaries, toMyReview, toReview, visibleFor, type StoredReport, type StoredReview } from './reviews';
import { BUSINESSES, DEMO_PETS, SEED } from './seed';
import { dayState, listWaiting, MAX_WAITING, waitingOf, type StoredWaiting } from './waiting';
import { demoVenueModel, othersVenueBookings, type StoredBizVenueBooking } from './venueSeed';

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
const NAME_MAX = 80;
const NOTES_MAX = 500;

interface Storage { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> }
/** A pet as demo keeps it: its owner, and the photo's local uri as its path. */
type StoredPet = Omit<Pet, 'photoUrl'> & { ownerId: string };
interface State {
  session: Session | null; profile: Profile | null; bookings: StoredBooking[]; biz?: BizState; admin?: AdminState;
  pushTokens?: { token: string; platform: 'ios' | 'android'; userId: string }[];
  reviews?: StoredReview[]; reviewSeq?: number; reviewReports?: StoredReport[]; reviewBlocks?: string[];
  /** Missing until first read: the demo starts with one open report on a sample business. */
  businessReports?: StoredBusinessReport[];
  /** Missing until first read: the demo customer starts with two pets. */
  pets?: StoredPet[]; petSeq?: number;
  /** Missing until first read: the demo pets start with a few records. */
  petRecords?: StoredPetRecord[]; recordSeq?: number;
  /** The customer's venue bookings at the demo venue (state saved before venues has none). */
  venueBookings?: StoredBizVenueBooking[]; venueSeq?: number;
  /** The days the customer waits for a time on (0069). */
  waiting?: StoredWaiting[]; waitingSeq?: number;
}

const summary = (b: BusinessDetail): BusinessSummary => ({
  id: b.id, nameAr: b.nameAr, nameEn: b.nameEn, categorySlug: b.categorySlug, cityId: b.cityId, district: b.district, districtEn: b.districtEn,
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
      return {
        session: p.session ?? null, profile: p.profile ?? null, bookings: p.bookings ?? [], biz: p.biz, admin: p.admin, pushTokens: p.pushTokens,
        reviews: p.reviews, reviewSeq: p.reviewSeq, reviewReports: p.reviewReports, reviewBlocks: p.reviewBlocks, businessReports: p.businessReports, pets: p.pets, petSeq: p.petSeq, petRecords: p.petRecords, recordSeq: p.recordSeq,
        venueBookings: p.venueBookings, venueSeq: p.venueSeq, waiting: p.waiting, waitingSeq: p.waitingSeq,
      };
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

  /** A venue's site visit (0043), found by its service. */
  const isVisitBooking = (b: Pick<StoredBooking, 'businessId' | 'serviceId'>) => {
    const business = BUSINESSES.find((x) => x.id === b.businessId);
    return business ? isSiteVisit(business, { id: b.serviceId }) : false;
  };
  // Demo has no "completed" step: a confirmed visit that has ended counts, for 30 days. A site visit is never reviewed, nor a
  // business that is not approved (0052; reinstated, it is again).
  const canReview = (hidden: Set<string>, uid: string, b: StoredBooking) => b.userId === uid && b.status === 'confirmed'
    && Date.parse(b.end) <= now().getTime() && Date.parse(b.end) >= now().getTime() - 30 * 86_400_000 && !isVisitBooking(b)
    && !hidden.has(b.businessId);
  // A group is one booking: one review, on any of its people's rows.
  const reviewed = (st: State, b: StoredBooking) => (st.reviews ?? []).some((r) => r.bookingId === b.id
    || (b.groupId !== undefined && st.bookings.some((k) => k.id === r.bookingId && k.groupId === b.groupId)));
  // A group once: the row of its first person.
  const reviewable = (st: State, uid: string) => {
    const hidden = hiddenSeedIds(st);
    const open = st.bookings.filter((b) => canReview(hidden, uid, b) && !reviewed(st, b));
    return open.filter((b) => !b.groupId || !open.some((o) => o.groupId === b.groupId && (o.start < b.start || (o.start === b.start && o.id < b.id))));
  };
  /** A customer sees a review that is not hidden, of an approved business; the business's owner and linked staff see all of theirs. */
  const canSeeReview = (st: State, uid: string, r: StoredReview) => {
    const own = st.biz?.businesses.find((x) => x.id === r.businessId);
    if (own && (own.ownerId === uid || st.biz?.staff.some((s) => s.businessId === r.businessId && s.profileId === uid && s.active))) return true;
    return !r.hidden && (own ? own.status === 'approved' : !hiddenSeedIds(st).has(r.businessId));
  };
  /** The signed-in person's review of this booking: a group has one, on any of its people's rows. */
  const reviewOfBooking = (st: State, uid: string, b: StoredBooking) => (st.reviews ?? []).find((r) => r.authorId === uid
    && (r.bookingId === b.id || (b.groupId !== undefined && st.bookings.some((k) => k.id === r.bookingId && k.groupId === b.groupId))));
  /** Upcoming bookings at a business, a group counted once. */
  const upcomingCount = (mine: StoredBooking[], businessId: string) => new Set(mine
    .filter((b) => b.businessId === businessId && b.status === 'confirmed' && Date.parse(b.start) >= now().getTime())
    .map((b) => b.groupId ?? b.id)).size;

  const petsOf = (st: State): StoredPet[] => (st.pets ??= DEMO_PETS.map((p) => ({ ...p, ownerId: USER_ID })));
  const toPet = (p: StoredPet): Pet => ({
    id: p.id, name: p.name, species: p.species, breed: p.breed, birthDate: p.birthDate, sex: p.sex, weightKg: p.weightKg, size: p.size,
    photoPath: p.photoPath, photoUrl: p.photoPath,
  });
  /** One of the signed-in person's pets, else not_found (another person's pet is not theirs to see). */
  const ownPet = (st: State, uid: string, id: string): StoredPet => {
    const pet = petsOf(st).find((p) => p.id === id && p.ownerId === uid);
    if (!pet) throw new AppError('not_found');
    return pet;
  };

  /** Every pet's records; the first read gives the demo pets still there their first records. */
  const recordsOf = (st: State): StoredPetRecord[] => {
    if (st.petRecords) return st.petRecords;
    const mine = (id: string) => (petsOf(st).some((p) => p.id === id && p.ownerId === USER_ID) ? id : undefined);
    const clinic = BUSINESSES.find((x) => x.id === SEED.ids.petClinic)!;
    st.petRecords = seedOwnerRecords(riyadhDay(now()), { lulu: mine(DEMO_PETS[0].id), raad: mine(DEMO_PETS[1].id) },
      { id: clinic.id, nameAr: clinic.nameAr, nameEn: clinic.nameEn });
    return st.petRecords;
  };
  /** One of the signed-in person's pets, else not_your_pet (as my_pet_records and save_pet_record). */
  const recordPet = (st: State, uid: string, id: string): StoredPet => {
    const pet = petsOf(st).find((p) => p.id === id && p.ownerId === uid);
    if (!pet) throw new AppError('not_your_pet');
    return pet;
  };
  const clinicNames = (id: string | null) => {
    const b = id ? BUSINESSES.find((x) => x.id === id) : undefined;
    return b ? { nameAr: b.nameAr, nameEn: b.nameEn } : undefined;
  };

  /** A listed venue's model (the demo has one), or null for anything else (as venue_availability: no rows). */
  const venueOf = (st: State, id: string): VenueModel | null =>
    (id === SEED.ids.venue && !hiddenSeedIds(st).has(id) ? demoVenueModel(now()) : null);
  /** Every booking holding a section of the demo venue: someone else's, and the customer's. */
  const heldAtVenue = (st: State) => [...othersVenueBookings(now()), ...(st.venueBookings ?? [])];
  /** The demo venue's events and closures, for its site visits (0047). */
  const venueCalendar = (st: State): VenueCalendar => ({ held: heldAtVenue(st), model: venueOf(st, SEED.ids.venue) });
  const toVenueBooking = (b: StoredBizVenueBooking): VenueBooking => {
    const business = BUSINESSES.find((x) => x.id === b.businessId)!;
    const model = demoVenueModel(now());
    const session = model.sessions.find((x) => x.id === b.sessionId);
    return {
      id: b.id, businessId: business.id, businessNameAr: business.nameAr, businessNameEn: business.nameEn, businessPhone: business.phone,
      district: business.district, districtEn: business.districtEn, venueType: business.venueType ?? null, cancelFreeHours: business.cancelFreeHours, sessionId: b.sessionId,
      // The session's names as booked (0042); a booking saved before them takes the session's current names.
      sessionNameAr: b.sessionNameAr ?? session?.nameAr ?? '', sessionNameEn: b.sessionNameEn ?? session?.nameEn ?? '', day: b.day, start: b.start, end: b.end, status: b.status,
      guests: b.guests, priceLines: copy(b.priceLines), total: b.total, notes: b.notes, termsId: b.termsId,
      termsVersion: model.terms.find((x) => x.id === b.termsId)?.version ?? null, termsAcceptedAt: b.termsAcceptedAt, lateCancel: b.lateCancel,
      cancelledAt: b.cancelledAt, createdAt: b.createdAt,
    };
  };

  // As the database (0036): a home visit's cancel window counts from when the staff member leaves.
  const cancelFrom = (b: StoredBooking) => Date.parse(b.atHome ? b.busyFrom ?? b.start : b.start);
  const toMine = (b: StoredBooking, all: StoredBooking[]): MyBooking => {
    const business = BUSINESSES.find((x) => x.id === b.businessId)!;
    const service = (business.services.find((x) => x.id === b.serviceId) ?? business.siteVisits?.find((x) => x.id === b.serviceId))!;
    return {
      id: b.id, businessId: business.id, businessNameAr: business.nameAr, businessNameEn: business.nameEn,
      businessPhone: business.phone, district: business.district, districtEn: business.districtEn, cancelFreeHours: business.cancelFreeHours,
      serviceNameAr: service.nameAr, serviceNameEn: service.nameEn,
      staffName: business.staff.find((m) => m.id === b.staffId)?.name ?? '',
      start: b.start, end: b.end, price: b.price, status: b.status, forSelf: b.forSelf, personName: b.personName,
      lateCancel: !isSiteVisit(business, service) && now().getTime() >= cancelFrom(b) - business.cancelFreeHours * 3_600_000, notes: b.notes,
      atHome: b.atHome ?? false, travelFee: b.travelFee ?? 0, homeAddress: b.home?.address ?? null,
      groupId: b.groupId ?? null, groupSize: b.groupId ? all.filter((x) => x.groupId === b.groupId).length : null,
      groupArrangement: b.groupArrangement ?? null, busyFrom: b.busyFrom ?? b.start, petId: b.petId ?? null,
      siteVisit: isSiteVisit(business, service), categorySlug: business.categorySlug,
    };
  };

  const biz = createDemoBiz({ now, need, save: (st) => save(st as State) });

  const admin = createDemoAdmin({ now, load, need, save: (st) => save(st as State), isAdmin });
  let sessionToken: string | null = null; // the token registered by this app session, removed on sign-out
  let self: Backend; // the object handed out, so sign-out goes through the same methods callers see

  const api: Backend = {
    mode: 'demo',
    capabilities: { enText: true, closeBusiness: true, reviewReports: true, businessReports: true, waiting: true, staffTitleEn: true },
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
        // A venue is booked for an event: searching venues by date needs no gender (0041).
        if (!f.gender && f.category !== 'venue') throw new AppError('gender_required');
        const st = await load();
        const day = f.day;
        const gender = f.gender;
        const today = riyadhDay(now());
        open = new Set(BUSINESSES.filter((b) => {
          if (isVenue(b)) {
            const m = venueOf(st, b.id);
            return m !== null && venueAvailability(m, day, heldAtVenue(st), today).some((r) => r.free);
          }
          return gender !== undefined && b.services.some((sv) => offeredTo(b, sv, gender)
            && slotsFor({ serviceId: sv.id, day, gender }, st.bookings, now(), venueCalendar(st)).length > 0);
        }).map((b) => b.id));
      }
      if (f.minRating !== undefined && !(f.minRating >= 1 && f.minRating <= 5)) throw new AppError('invalid');
      const state = await load();
      const hidden = hiddenSeedIds(state);
      const ratings = f.minRating === undefined ? {} : summaries(state, BUSINESSES.map((b) => b.id));
      const wantKey = districtKey(f.district ?? '');
      /** Home-visit services of a listed business (it has home visits on and a location), offered to the gender when one is given. */
      const homeServices = (b: BusinessDetail) => (b.homeVisits && isLatLng(b.lat, b.lng)
        ? b.services.filter((sv) => sv.homeVisit && (!f.gender || offeredTo(b, sv, f.gender))) : []);
      const priceOf = (b: BusinessDetail): number | null => (f.homeVisit
        ? homeServices(b).reduce<number | null>((m, sv) => (m === null || sv.price < m ? sv.price : m), null) : b.minPrice);
      if (f.homeVisit && open) {
        const day = f.day!;
        const gender = f.gender;
        for (const id of [...open]) {
          const b = BUSINESSES.find((x) => x.id === id)!;
          if (!homeServices(b).some((sv) => slotsFor({ serviceId: sv.id, day, gender: gender!, atHome: true }, state.bookings, now()).length > 0)) open.delete(id);
        }
      }
      const rows = BUSINESSES.filter((b) => !hidden.has(b.id) && (!open || open.has(b.id)) && matchesName(f.query ?? '', b.nameAr, b.nameEn)
        && (wantKey === '' || districtKey(b.district) === wantKey)
        && (!f.homeVisit || homeServices(b).length > 0)
        && (f.minRating === undefined || (ratings[b.id]?.average ?? 0) >= f.minRating)
        && (!f.category || b.categorySlug === f.category)
        && (!f.cityId || b.cityId === f.cityId)
        && (!f.gender || b.serves === 'both' || b.serves === (f.gender === 'male' ? 'men' : 'women'))
        && (!f.femaleStaff || b.hasFemaleStaff)
        && (f.maxPrice === undefined || (priceOf(b) !== null && priceOf(b)! <= f.maxPrice)));
      const offset = f.offset ?? 0;
      return copy(rows.slice(offset, offset + (f.limit ?? 20)).map((b) => ({ ...summary(b), minPrice: priceOf(b) })));
    },
    async searchDistricts(cityId) {
      const hidden = hiddenSeedIds(await load());
      // One option per key, as the database (0063): the Arabic label is the most common trimmed spelling («حى » folded into
      // «حي »), ties to the alphabetically first; the English one the most common non-empty English spelling of the key, or ''.
      const pick = (counts: Map<string, number>) => [...counts].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0]?.[0] ?? '';
      const keys = new Map<string, { ar: Map<string, number>; en: Map<string, number> }>();
      for (const b of BUSINESSES.filter((x) => x.cityId === cityId && !hidden.has(x.id))) {
        const key = districtKey(b.district);
        if (key === '') continue;
        const label = b.district.trim().replace(/\s+/g, ' ').replace(/^حى\s/, 'حي ');
        const english = b.districtEn.trim().replace(/\s+/g, ' ');
        const g = keys.get(key) ?? { ar: new Map<string, number>(), en: new Map<string, number>() };
        g.ar.set(label, (g.ar.get(label) ?? 0) + 1);
        if (english !== '') g.en.set(english, (g.en.get(english) ?? 0) + 1);
        keys.set(key, g);
      }
      const options = [...keys.values()].map((g) => ({ district: pick(g.ar), districtEn: pick(g.en) }));
      return options.sort((a, b) => (a.district < b.district ? -1 : a.district > b.district ? 1 : 0)).slice(0, 100);
    },
    async getBusiness(id) {
      const b = BUSINESSES.find((x) => x.id === id);
      if (!b || hiddenSeedIds(await load()).has(id)) throw new AppError('not_found');
      return copy(b);
    },
    async slotsOnDate(q) { validDay(q.day); const st = await load(); return slotsFor(q, st.bookings, now(), venueCalendar(st)); },
    async dayIsFull(q) { validDay(q.day); const st = await load(); return dayState(q, st.bookings, now(), venueCalendar(st)) === 'full'; },
    async waitForDay(q) {
      const { st, session: { userId } } = await need();
      // As wait_for_day: invalid for a day, gender or who that is not there, or a staff member who does not offer the service.
      const found = findService(q.serviceId);
      if (!isDay(q.day) || !found || (q.gender !== 'male' && q.gender !== 'female') || typeof q.forSelf !== 'boolean'
        || (q.staffId && !staffWho(found.business, found.service).some((m) => m.id === q.staffId))) throw new AppError('invalid');
      const staffId = q.staffId ?? null;
      const atHome = q.atHome ?? false;
      const rows = waitingOf(st);
      const same = (w: StoredWaiting) => w.userId === userId && w.serviceId === q.serviceId && w.staffId === staffId && w.day === q.day
        && w.gender === q.gender && w.atHome === atHome && w.forSelf === q.forSelf;
      const open = rows.find((w) => same(w) && !w.told);
      if (open) return open.id;
      const state = dayState(q, st.bookings, now(), venueCalendar(st));
      if (state === 'open') throw new AppError('times_open');
      if (state === 'closed') throw new AppError('not_full');
      const today = riyadhDay(now());
      if (rows.filter((w) => w.userId === userId && !w.told && w.day >= today).length >= MAX_WAITING) throw new AppError('too_many_waiting');
      st.waitingSeq = (st.waitingSeq ?? 0) + 1;
      const id = `33000000-0000-4000-8000-${String(st.waitingSeq).padStart(12, '0')}`;
      // An earlier request for the same choice that was told: this one replaces it.
      st.waiting = [...rows.filter((w) => !same(w)),
        { id, userId, serviceId: q.serviceId, staffId, day: q.day, gender: q.gender, atHome, forSelf: q.forSelf, createdAt: now().toISOString(), told: false }];
      await save(st);
      return id;
    },
    async stopWaiting(id) {
      const { st, session: { userId } } = await need();
      st.waiting = waitingOf(st).filter((w) => !(w.id === id && w.userId === userId));
      await save(st);
    },
    async myWaiting() {
      const { st, session: { userId } } = await need();
      const hidden = hiddenSeedIds(st);
      const rows = listWaiting(st, userId, now(), venueCalendar(st), (w) => {
        const found = findService(w.serviceId);
        if (!found || hidden.has(found.business.id)) return null;
        const member = w.staffId ? found.business.staff.find((m) => m.id === w.staffId) : null;
        if (w.staffId && !member) return null;
        const { business, service } = found;
        return { businessId: business.id, businessNameAr: business.nameAr, businessNameEn: business.nameEn, serviceId: service.id, serviceNameAr: service.nameAr,
          serviceNameEn: service.nameEn, staffId: member?.id ?? null, staffName: member?.name ?? null };
      });
      await save(st);
      return copy(rows);
    },
    async createBooking(input: BookingInput) {
      const { st, session: { userId } } = await need();
      const profile = profileOf(st);
      const found = findService(input.serviceId);
      if (!found) throw new AppError('unavailable');
      const { business, service } = found;
      // A pet clinic's service is for one of the booker's pets (0037); anywhere else a pet is refused.
      const petClinic = isPetClinic(business);
      let pet: StoredPet | undefined;
      if (petClinic) {
        if (!input.petId) throw new AppError('pet_required');
        pet = petsOf(st).find((p) => p.id === input.petId && p.ownerId === userId);
        if (!pet) throw new AppError('not_your_pet');
      } else if (input.petId) {
        throw new AppError('invalid');
      }
      // A venue's site visit (0043) is the booker's own, at the venue.
      const visit = isSiteVisit(business, service);
      if (visit && (input.guest || input.home)) throw new AppError('invalid');
      const forSelf = !input.guest && !pet;
      const personGender = pet ? profile.gender : input.guest ? input.guest.gender : profile.gender;
      const personName = (pet ? pet.name : input.guest ? input.guest.name : profile.fullName).trim();
      if (!personName) throw new AppError('name_required');
      if (!pet && input.guest?.phone && !normalizeSaPhone(input.guest.phone)) throw new AppError('invalid_phone');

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
        if (distanceKm(business.lat as number, business.lng as number, lat, lng) > business.homeRadiusKm) throw new AppError('out_of_area');
        travel = t;
        home = { lat, lng, address };
      }

      const startMs = Date.parse(input.start);
      if (Number.isNaN(startMs)) throw new AppError('invalid');
      const problem = startProblem(service, startMs, now(), travel) ?? (visit ? visitProblem(business, service, startMs, venueCalendar(st)) : null);
      if (problem) throw new AppError(problem);
      const endMs = startMs + service.durationMin * 60_000;

      const mine = st.bookings.filter((b) => b.userId === userId);
      if (upcomingCount(mine, business.id) >= BOOKING_LIMIT) throw new AppError('booking_limit');
      // One upcoming site visit per venue and account.
      if (visit && mine.some((b) => b.businessId === business.id && isVisitBooking(b) && b.status === 'confirmed'
        && Date.parse(b.start) > now().getTime())) throw new AppError('visit_limit');
      const key = personKey({ userId, forSelf, personName, petId: pet?.id });
      if (mine.some((b) => personKey(b) === key && overlaps(b, startMs, endMs))) throw new AppError('person_busy');

      // At a pet clinic the booker's gender plays no part; nor for a venue's site visit.
      if (!petClinic && !visit) {
        if (!personGender) throw new AppError('gender_required');
        if (personGender !== service.gender) throw new AppError('gender_section');
      }
      const doers = eligibleStaff(business, service, personGender);
      if (input.staffId) {
        const chosen = business.staff.find((m) => m.id === input.staffId);
        if (!chosen || chosen.sectionId !== service.sectionId || !chosen.serviceIds.includes(service.id)) throw new AppError('staff_cannot');
        if (!petClinic && service.sameGenderStaff && chosen.gender !== personGender) throw new AppError('gender_staff');
      }
      const staff = leastBusy(input.staffId ? doers.filter((m) => m.id === input.staffId) : doers, startMs, endMs, st.bookings, travel);
      if (!staff) throw new AppError('staff_busy');

      const id = `10000000-0000-4000-8000-${String(st.bookings.length + 1).padStart(12, '0')}`;
      st.bookings.push({
        id, userId, businessId: business.id, serviceId: service.id, staffId: staff.id,
        start: new Date(startMs).toISOString(), end: endOf(startMs, service), status: 'confirmed',
        forSelf, personName, personGender, price: priceFor(service, pet?.size), notes: input.notes ?? '', ...(pet ? { petId: pet.id } : null),
        busyFrom: new Date(startMs - travel * MIN).toISOString(), busyUntil: new Date(endMs + travel * MIN).toISOString(),
        atHome: home !== undefined, travelFee: home ? business.homeFee : 0, ...(home ? { home } : null),
      });
      await save(st);
      return id;
    },
    async myBookings(upcoming, offset = 0) {
      const { st, session: { userId } } = await need();
      const t = now().getTime();
      const rows = st.bookings.filter((b) => b.userId === userId
        && (upcoming === (b.status === 'confirmed' && Date.parse(b.start) >= t)));
      rows.sort((a, b) => (upcoming ? 1 : -1) * (Date.parse(a.start) - Date.parse(b.start)));
      return rows.slice(offset, offset + MY_BOOKINGS_PAGE).map((b) => toMine(b, st.bookings));
    },
    async groupSlots(q) {
      validDay(q.day);
      const { business, services } = groupServices(q);
      const st = await load();
      if (hiddenSeedIds(st).has(business.id)) return []; // not listed: no times, as for a business that is not approved
      return groupSlotsFor(business, services, q.people.map((p) => p.gender ?? null), q.day, q.arrangement, st.bookings, now());
    },
    // The database's order of checks (0034's create_group_booking); any refusal stores nothing.
    async createGroupBooking(input) {
      const { st, session: { userId } } = await need();
      const startMs = Date.parse(input.start);
      if (Number.isNaN(startMs)) throw new AppError('invalid');
      const { business, services } = groupServices(input);
      const people = input.people;
      if (people.some((p) => p.self !== undefined && p.self !== null && typeof p.self !== 'boolean')) throw new AppError('invalid');
      if (people.filter((p) => p.self).length > 1) throw new AppError('invalid');
      const profile = profileOf(st);
      const names = people.map((p) => (p.self ? profile.fullName : p.name ?? '').trim());
      const genders = people.map((p) => (p.self ? profile.gender : p.gender ?? null));
      for (const name of names) {
        if (!name) throw new AppError('name_required');
        if (name.length > NAME_MAX) throw new AppError('too_long');
      }
      const notes = (input.notes ?? '').trim();
      if (notes.length > NOTES_MAX) throw new AppError('too_long');
      if (new Set(names.map((n) => n.toLowerCase())).size < names.length) throw new AppError('duplicate');
      if (hiddenSeedIds(st).has(business.id)) throw new AppError('unavailable');

      const mine = st.bookings.filter((b) => b.userId === userId);
      if (upcomingCount(mine, business.id) >= BOOKING_LIMIT) throw new AppError('booking_limit');
      const starts = groupStarts(services, startMs, input.arrangement);
      for (const [i, p] of people.entries()) {
        const key = personKey({ userId, forSelf: p.self === true, personName: names[i] });
        const endMs = starts[i] + services[i].durationMin * MIN;
        if (mine.some((b) => personKey(b) === key && overlaps(b, starts[i], endMs))) throw new AppError('person_busy');
      }
      const plan = planGroup(business, services, genders, startMs, input.arrangement, st.bookings, now());
      if (typeof plan === 'string') throw new AppError(plan);

      const groupId = `11000000-0000-4000-8000-${String(new Set(st.bookings.flatMap((b) => (b.groupId ? [b.groupId] : []))).size + 1).padStart(12, '0')}`;
      for (const [i, service] of services.entries()) {
        const start = plan.starts[i];
        st.bookings.push({
          id: `10000000-0000-4000-8000-${String(st.bookings.length + 1).padStart(12, '0')}`, userId, businessId: business.id,
          serviceId: service.id, staffId: plan.staffIds[i], start: new Date(start).toISOString(), end: endOf(start, service),
          status: 'confirmed', forSelf: people[i].self === true, personName: names[i], personGender: genders[i] as NonNullable<typeof genders[number]>,
          price: service.price, notes, groupId, groupArrangement: input.arrangement,
        });
      }
      await save(st);
      return groupId;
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
          const starts = b.services.filter((s) => offeredTo(b, s, gender))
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
      if (now().getTime() >= cancelFrom(b)) throw new AppError('too_late');
      b.status = 'cancelled_by_customer';
      // A group is one booking: every person still to come is cancelled with it.
      if (b.groupId) {
        for (const k of st.bookings) {
          if (k.groupId === b.groupId && k.status === 'confirmed' && Date.parse(k.start) > now().getTime()) k.status = 'cancelled_by_customer';
        }
      }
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
      return isBlocked(st, session.userId) ? [] : reviewable(st, session.userId).map((b) => b.id);
    },
    async submitReview(bookingId, rating, body) {
      const { st, session } = await need();
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new AppError('invalid');
      const text = (body ?? '').trim();
      if (text.length > 500) throw new AppError('too_long');
      if (!reviewTextOk(text)) throw new AppError('bad_words');
      if (isBlocked(st, session.userId)) throw new AppError('not_reviewable');
      const all = ensureReviews(st);
      // As the server (0052): a booking that cannot be reviewed (not found, not the customer's, not over, a site visit, a
      // business that is not approved) is refused before a review already written is.
      const target = st.bookings.find((x) => x.id === bookingId);
      const b = target && canReview(hiddenSeedIds(st), session.userId, target) ? target : null;
      if (!b) throw new AppError('not_reviewable');
      if (all.some((r) => r.bookingId === bookingId) || reviewed(st, b)) throw new AppError('already_reviewed');
      const svc = BUSINESSES.find((x) => x.id === b.businessId)?.services.find((x) => x.id === b.serviceId);
      // A counter, not the length: a deleted review's number is never given again.
      st.reviewSeq = (st.reviewSeq ?? all.length) + 1;
      all.push({
        id: `41000000-0000-4000-8000-${String(st.reviewSeq).padStart(12, '0')}`, bookingId, businessId: b.businessId, authorId: session.userId,
        author: firstName(profileOf(st).fullName), rating, body: text, serviceNameAr: svc?.nameAr ?? '',
        serviceNameEn: svc?.nameEn ?? '', reply: null, repliedAt: null, hidden: false, createdAt: now().toISOString(),
      });
      await save(st);
    },
    async reportReview(reviewId, reason) {
      const { st, session } = await need();
      if (!(REVIEW_REPORT_REASONS as readonly string[]).includes(reason)) throw new AppError('invalid');
      const r = ensureReviews(st).find((x) => x.id === reviewId);
      if (!r || !canSeeReview(st, session.userId, r)) throw new AppError('not_found');
      if (r.authorId === session.userId && r.reply === null) throw new AppError('forbidden'); // the business's reply may be the insult
      const reports = ensureReports(st);
      if (reports.some((q) => q.reviewId === reviewId && q.reporterId === session.userId)) return; // again: nothing, also once handled
      const since = now().getTime() - 24 * 3_600_000;
      if (reports.filter((q) => q.reporterId === session.userId && Date.parse(q.createdAt) > since).length >= 20) throw new AppError('too_many_reports');
      reports.push({ reviewId, reporterId: session.userId, reason: reason as ReviewReportReason, createdAt: now().toISOString(), handledAt: null });
      await save(st);
    },
    async reportBusiness(businessId, reason) {
      const { st, session } = await need();
      if (!(BUSINESS_REPORT_REASONS as readonly string[]).includes(reason)) throw new AppError('invalid');
      // As the database: only an approved business is found, and its owner and linked staff cannot report it.
      const own = st.biz?.businesses.find((x) => x.id === businessId);
      const approved = own ? own.status === 'approved' : BUSINESSES.some((x) => x.id === businessId) && !hiddenSeedIds(st).has(businessId);
      if (!approved) throw new AppError('not_found');
      if (own && (own.ownerId === session.userId || st.biz?.staff.some((s) => s.businessId === businessId && s.profileId === session.userId && s.active))) throw new AppError('forbidden');
      const reports = ensureBusinessReports(st);
      if (reports.some((q) => q.businessId === businessId && q.reporterId === session.userId && q.handledAt === null)) return; // again while open: nothing
      const since = now().getTime() - 24 * 3_600_000;
      if (reports.filter((q) => q.reporterId === session.userId && Date.parse(q.createdAt) > since).length >= 20) throw new AppError('too_many_reports');
      reports.push({ businessId, reporterId: session.userId, reason: reason as BusinessReportReason, createdAt: now().toISOString(), handledAt: null });
      await save(st);
    },
    async myReview(bookingId) {
      const { st, session } = await need();
      const b = st.bookings.find((x) => x.id === bookingId && x.userId === session.userId);
      const r = b ? reviewOfBooking(st, session.userId, b) : undefined;
      return r ? copy(toMyReview(r)) : null;
    },
    async deleteMyReview(reviewId) {
      const { st, session } = await need();
      const r = ensureReviews(st).find((x) => x.id === reviewId && x.authorId === session.userId);
      if (!r) throw new AppError('not_found');
      if (r.hidden) throw new AppError('forbidden'); // deleting it and writing it again would undo the admin's decision
      st.reviews = ensureReviews(st).filter((x) => x.id !== reviewId);
      st.reviewReports = reportsOf(st).filter((q) => q.reviewId !== reviewId);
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
      // A closed business no longer holds the account back (0066); the demo, which keeps one person's data, removes it with the rest.
      if (st.biz?.businesses.some((x) => x.ownerId === session.userId && x.status !== 'closed')) throw new AppError('owns_business');
      // Demo keeps one person's data: it all goes.
      st.bookings = [];
      st.venueBookings = [];
      st.waiting = waitingOf(st).filter((w) => w.userId !== session.userId);
      st.profile = null;
      st.biz = undefined;
      st.pushTokens = (st.pushTokens ?? []).filter((x) => x.userId !== session.userId);
      st.reviews = ensureReviews(st).filter((r) => r.authorId !== session.userId);
      // A report stays without its reporter, unless its review went with its author; a block goes with the person.
      st.reviewReports = reportsOf(st).filter((q) => st.reviews?.some((r) => r.id === q.reviewId)).map((q) => (q.reporterId === session.userId ? { ...q, reporterId: null } : q));
      st.reviewBlocks = (st.reviewBlocks ?? []).filter((k) => k !== session.userId);
      // A business report stays without its reporter; the person's own businesses go with them, and their reports with those.
      st.businessReports = businessReportsOf(st).filter((q) => BUSINESSES.some((b) => b.id === q.businessId)).map((q) => (q.reporterId === session.userId ? { ...q, reporterId: null } : q));
      const gone = new Set(petsOf(st).filter((p) => p.ownerId === session.userId).map((p) => p.id));
      st.petRecords = recordsOf(st).filter((r) => !gone.has(r.petId));
      st.pets = petsOf(st).filter((p) => p.ownerId !== session.userId);
      sessionToken = null;
      await setSession(st, null);
    },
    async listPets() {
      const { st, session } = await need();
      return copy(petsOf(st).filter((p) => p.ownerId === session.userId).map(toPet));
    },
    async savePet(input) {
      const { st, session: { userId } } = await need();
      const problem = petProblem(input, riyadhDay(now()));
      if (problem) throw new AppError(problem);
      const values = cleanPet(input);
      let pet: StoredPet;
      if (input.id) {
        pet = Object.assign(ownPet(st, userId, input.id), values);
      } else {
        if (petsOf(st).filter((p) => p.ownerId === userId).length >= PET_LIMITS.maxPets) throw new AppError('too_many_pets');
        st.petSeq = (st.petSeq ?? DEMO_PETS.length) + 1;
        pet = { id: `32000000-0000-4000-8000-${String(st.petSeq).padStart(12, '0')}`, ...values, photoPath: null, ownerId: userId };
        petsOf(st).push(pet);
      }
      await save(st);
      return copy(toPet(pet));
    },
    async deletePet(id) {
      const { st, session: { userId } } = await need();
      const pet = ownPet(st, userId, id);
      st.pets = petsOf(st).filter((p) => p !== pet);
      st.petRecords = recordsOf(st).filter((r) => r.petId !== id); // its records go with it
      // As the database: the bookings keep the pet's name, not the link.
      for (const b of st.bookings) if (b.petId === id) delete b.petId;
      await save(st);
    },
    async uploadPetPhoto(petId, localUri) {
      const { st, session: { userId } } = await need();
      ownPet(st, userId, petId).photoPath = localUri;
      await save(st);
    },
    async petRecords(petId) {
      const { st, session: { userId } } = await need();
      recordPet(st, userId, petId);
      const rows = recordsOf(st).filter((r) => r.petId === petId);
      await save(st);
      return copy(sortRecords(rows.map((r) => toPetRecord(r, r.businessId === null, clinicNames(r.businessId)))));
    },
    async savePetRecord(petId, input) {
      const { st, session: { userId } } = await need();
      const problem = recordProblem(input, riyadhDay(now()));
      if (problem) throw new AppError(problem);
      recordPet(st, userId, petId);
      const list = recordsOf(st);
      let id = input.id;
      if (id) {
        const r = list.find((x) => x.id === id && x.petId === petId);
        if (!r) throw new AppError('not_found');
        if (r.businessId !== null) throw new AppError('forbidden'); // a clinic's record is the clinic's
      } else {
        if (list.filter((x) => x.petId === petId).length >= RECORD_LIMITS.maxPerPet) throw new AppError('too_many_records');
        st.recordSeq = (st.recordSeq ?? 10) + 1;
        id = `33000000-0000-4000-8000-${String(st.recordSeq).padStart(12, '0')}`;
      }
      writeRecord(list, input, { id, petId, businessId: null, clinicNameAr: null, clinicNameEn: null }, now());
      await save(st);
      return id;
    },
    async deletePetRecord(id) {
      const { st, session: { userId } } = await need();
      const list = recordsOf(st);
      // Any record of one of their pets, a clinic's too (the owner can delete all of their pet's data).
      const r = list.find((x) => x.id === id && petsOf(st).some((p) => p.id === x.petId && p.ownerId === userId));
      if (!r) throw new AppError('not_found');
      st.petRecords = list.filter((x) => x !== r);
      await save(st);
    },
    async getVenue(businessId) {
      const m = venueOf(await load(), businessId);
      if (!m) return { sections: [], sessions: [], addons: [], terms: null };
      return copy({
        sections: m.sections, sessions: withFromPrice(m.sessions.filter((s) => s.active), m.sections),
        addons: m.addons.filter((a) => a.active), terms: currentTerms(m),
      });
    },
    async venueAvailability(businessId, day) {
      if (!isVenueDay(day)) throw new AppError('invalid');
      const st = await load();
      const m = venueOf(st, businessId);
      return m ? venueAvailability(m, day, heldAtVenue(st), riyadhDay(now())) : [];
    },
    // create_venue_booking's order of checks; a refusal stores nothing.
    async createVenueBooking(input) {
      const { st, session: { userId } } = await need();
      const profile = profileOf(st);
      const fallback: VenueModel = {
        businessId: input.businessId, approved: false, maxDaysAhead: 0, cancelFreeHours: 0, venueType: null, amenities: [], sections: [], sessions: [],
        overrides: [], addons: [], terms: [],
      };
      const m = venueOf(st, input.businessId) ?? fallback;
      const mine = (st.venueBookings ?? []).filter((b) => b.userId === userId);
      const ok = checkVenueBooking(m, input, { name: profile.fullName, today: riyadhDay(now()), now: now(), mine, held: heldAtVenue(st) });
      const session = m.sessions.find((s) => s.id === input.sessionId);
      st.venueSeq = (st.venueSeq ?? 0) + 1;
      const id = `12000000-0000-4000-8000-${String(st.venueSeq).padStart(12, '0')}`;
      (st.venueBookings ??= []).push({
        id, businessId: m.businessId, userId, sessionId: input.sessionId, sessionNameAr: session?.nameAr, sessionNameEn: session?.nameEn,
        day: input.day, sectionIds: [...input.sectionIds], start: ok.start, end: ok.end,
        status: 'confirmed', guests: input.guests, personName: profile.fullName.trim(), personPhone: profile.phone, notes: ok.notes,
        priceLines: ok.lines, total: ok.total, termsId: ok.termsId, termsAcceptedAt: ok.termsId ? now().toISOString() : null, lateCancel: false,
        cancelledAt: null, createdAt: now().toISOString(),
      });
      await save(st);
      return id;
    },
    async myVenueBookings(upcoming, offset = 0) {
      const { st, session: { userId } } = await need();
      const t = now().getTime();
      const rows = (st.venueBookings ?? []).filter((b) => b.userId === userId
        && upcoming === ((b.status === 'confirmed' || b.status === 'pending_payment') && Date.parse(b.end) > t));
      rows.sort((a, b) => (upcoming ? 1 : -1) * (Date.parse(a.start) - Date.parse(b.start)) || a.id.localeCompare(b.id));
      return rows.slice(offset, offset + MY_BOOKINGS_PAGE).map(toVenueBooking);
    },
    async venueTerms(id) {
      // Every version of the demo venue's terms (as the venue_terms read: visible while the venue is).
      const m = venueOf(await load(), SEED.ids.venue);
      return copy(m?.terms.find((x) => x.id === id) ?? null);
    },
    async cancelVenueBooking(id) {
      const { st, session: { userId } } = await need();
      const b = (st.venueBookings ?? []).find((x) => x.id === id);
      if (!b) throw new AppError('not_found');
      const business = BUSINESSES.find((x) => x.id === b.businessId);
      applyVenueStatus(b, 'cancelled_by_customer', { booker: b.userId === userId, owner: false, staff: false }, now(), business?.cancelFreeHours ?? 0, []);
      await save(st);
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
