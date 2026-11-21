import AsyncStorage from '@react-native-async-storage/async-storage';

import { AppError } from '@/lib/errors';
import { normalizeSaPhone } from '@/lib/phone';

import type { Backend } from '../backend';
import type {
  BookingInput, BusinessDetail, BusinessSummary, MyBooking, Profile, SearchFilters, Session,
} from '../types';
import {
  endOf, eligibleStaff, findService, leastBusy, overlaps, personKey, slotsFor, startProblem, type StoredBooking,
} from './rules';
import { BUSINESSES, CATEGORIES, CITIES } from './seed';

const KEY = 'demo-state';
const CODE = '123456';
const USER_ID = '00000000-0000-4000-8000-f00000000001';
const BOOKING_LIMIT = 3;

interface Storage { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> }
interface State { session: Session | null; profile: Profile | null; bookings: StoredBooking[] }

const summary = (b: BusinessDetail): BusinessSummary => ({
  id: b.id, nameAr: b.nameAr, nameEn: b.nameEn, categorySlug: b.categorySlug, cityId: b.cityId, district: b.district,
  serves: b.serves, minPrice: b.minPrice, hasFemaleStaff: b.hasFemaleStaff,
});

export function createDemoBackend(opts: { now?: () => Date; storage?: Storage } = {}): Backend {
  const now = opts.now ?? (() => new Date());
  const storage = opts.storage ?? AsyncStorage;
  let loaded: Promise<State> | null = null;
  const listeners = new Set<(s: Session | null) => void>();

  const load = (): Promise<State> => (loaded ??= storage.getItem(KEY).then((raw) => {
    try {
      const p = raw ? (JSON.parse(raw) as Partial<State>) : {};
      return { session: p.session ?? null, profile: p.profile ?? null, bookings: p.bookings ?? [] };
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
    listeners.forEach((cb) => cb(s));
  };
  const need = async (): Promise<{ st: State; session: Session }> => {
    const st = await load();
    if (!st.session) throw new AppError('auth_required');
    return { st, session: st.session };
  };
  const profileOf = (st: State): Profile => {
    if (!st.profile) throw new AppError('auth_required');
    return st.profile;
  };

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
    };
  };

  return {
    mode: 'demo',
    getSession: async () => (await load()).session,
    onAuthChange(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    async requestCode() {},
    async verifyCode(phone, code) {
      if (code !== CODE) throw new AppError('bad_code');
      const st = await load();
      st.profile = { id: USER_ID, fullName: '', gender: null, locale: 'ar', hijriFirst: true, consentedAt: null, ...st.profile, phone };
      const s = { userId: USER_ID, phone };
      await setSession(st, s);
      return s;
    },
    async signOut() { await setSession(await load(), null); },
    async getProfile() { return profileOf((await need()).st); },
    async updateProfile(patch) {
      const { st } = await need();
      st.profile = { ...profileOf(st), ...patch };
      await save(st);
      return st.profile;
    },
    listCities: async () => CITIES,
    listCategories: async () => CATEGORIES,
    async searchBusinesses(f: SearchFilters) {
      const rows = BUSINESSES.filter((b) => (!f.category || b.categorySlug === f.category)
        && (!f.cityId || b.cityId === f.cityId)
        && (!f.gender || b.serves === 'both' || b.serves === (f.gender === 'male' ? 'men' : 'women'))
        && (!f.femaleStaff || b.hasFemaleStaff)
        && (f.maxPrice === undefined || (b.minPrice !== null && b.minPrice <= f.maxPrice)));
      const offset = f.offset ?? 0;
      return rows.slice(offset, offset + (f.limit ?? 20)).map(summary);
    },
    async getBusiness(id) {
      const b = BUSINESSES.find((x) => x.id === id);
      if (!b) throw new AppError('not_found');
      return b;
    },
    async slotsOnDate(q) { return slotsFor(q, (await load()).bookings, now()); },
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

      const startMs = Date.parse(input.start);
      if (Number.isNaN(startMs)) throw new AppError('invalid');
      const problem = startProblem(service, startMs, now());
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
      const staff = leastBusy(input.staffId ? doers.filter((m) => m.id === input.staffId) : doers, startMs, endMs, st.bookings);
      if (!staff) throw new AppError('staff_busy');

      const id = `00000000-0000-4000-8000-b${String(st.bookings.length + 1).padStart(11, '0')}`;
      st.bookings.push({
        id, userId, businessId: business.id, serviceId: service.id, staffId: staff.id,
        start: new Date(startMs).toISOString(), end: endOf(startMs, service), status: 'confirmed',
        forSelf, personName, personGender, price: service.price, notes: input.notes ?? '',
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
    async cancelBooking(id) {
      const { st, session: { userId } } = await need();
      const b = st.bookings.find((x) => x.id === id && x.userId === userId);
      if (!b) throw new AppError('not_found');
      if (b.status !== 'confirmed') throw new AppError('invalid_transition');
      if (now().getTime() >= Date.parse(b.start)) throw new AppError('too_late');
      b.status = 'cancelled_by_customer';
      await save(st);
    },
  };
}
