import type { BookingStatus, Gender, Serves } from './types';

export type BusinessStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type BizRole = 'owner' | 'staff';

export interface MyBusiness { id: string; nameAr: string; nameEn: string; status: BusinessStatus; role: BizRole; staffId: string | null; statusNote: string }

export interface NewBusiness {
  nameAr: string; nameEn: string; categorySlug: string; cityId: string; serves: Serves;
  crNumber: string; district: string; address: string; phone: string;
}

export interface BizSettings {
  id: string; nameAr: string; nameEn: string; description: string; district: string; address: string;
  phone: string | null; lat: number | null; lng: number | null; categorySlug: string; cityId: string; serves: Serves;
  crNumber: string; status: BusinessStatus; hideStaffPhotos: boolean; closesForPrayer: boolean; prayerMinutes: number;
  jumuahMinutes: number; slotIntervalMin: number; minNoticeMin: number; maxDaysAhead: number; cancelFreeHours: number;
  /** Home visits (barbers and event services only): radius 1–50 km, travel fee 0–500 SAR, travel time 0–120 minutes each way. */
  homeVisits: boolean; homeRadiusKm: number; homeFee: number; homeTravelMin: number;
  /** Group bookings (event services only). */
  groupBookings: boolean;
  sections: { id: string; gender: Gender }[];
}
/** What an owner may change from the app; the rest needs an admin once approved. */
export type SettingsPatch = Partial<Omit<BizSettings, 'id' | 'nameAr' | 'categorySlug' | 'cityId' | 'serves' | 'crNumber' | 'status' | 'sections'>>;

export interface BizService {
  id: string; sectionId: string; nameAr: string; nameEn: string; durationMin: number; bufferMin: number; price: number;
  sameGenderStaff: boolean; throughPrayer: boolean; needsRoom: boolean; active: boolean; staffIds: string[];
  /** Offered as a home visit (when the business has home visits on). */
  homeVisit: boolean;
}
/** Leaving out `homeVisit` keeps what is saved (off for a new service). */
export type ServiceInput = Omit<BizService, 'id' | 'active' | 'homeVisit'> & { id?: string; homeVisit?: boolean };

export interface BizStaff {
  id: string; sectionId: string; name: string; title: string; phone: string | null; gender: Gender;
  showPhoto: boolean; photoPath: string | null; active: boolean; linked: boolean; serviceIds: string[];
}
export type StaffInput = Pick<BizStaff, 'sectionId' | 'name' | 'title' | 'phone' | 'showPhoto' | 'serviceIds'> & { id?: string };

export interface BizRoom { id: string; sectionId: string; name: string; active: boolean }
export interface RoomInput { id?: string; sectionId: string; name: string }

export type Schedule = 'regular' | 'ramadan';
/** Wall times are HH:MM in Riyadh; an end before the start runs past midnight. */
export interface ShiftRow { staffId: string; schedule: Schedule; weekday: number; start: string; end: string }
export type ShiftTimes = Omit<ShiftRow, 'staffId' | 'schedule'>;
export interface ShiftOverride { id: string; staffId: string; day: string; start: string; end: string }
/** staffId null means the whole business is closed. */
export interface TimeOff { id: string; staffId: string | null; startsAt: string; endsAt: string; reason: string }

export interface BizBooking {
  id: string; serviceId: string; serviceNameAr: string; serviceNameEn: string; staffId: string; staffName: string;
  roomId: string | null; start: string; end: string; busyUntil: string; status: BookingStatus; source: 'app' | 'walk_in';
  personFirstName: string; personName: string | null; personPhone: string | null; personGender: Gender;
  notes: string | null; price: number; lateCancel: boolean; conflict: boolean;
  /** A home visit: the travel fee, and the address and location (null unless the caller is the owner or the booking's staff). */
  atHome: boolean; travelFee: number; homeAddress: string | null; homeLat: number | null; homeLng: number | null;
  /** When the staff member is busy from: the start, or for a home visit when they leave. */
  busyFrom: string;
  /** A person of a group booking: the group and how many people it has (null for a single booking). */
  groupId: string | null; groupSize: number | null;
}
export interface BookingsOptions { staffId?: string; includeCancelled?: boolean }
export interface WalkInInput { serviceId: string; staffId: string; start?: string; name?: string; phone?: string }
export type BizStatus = 'completed' | 'no_show' | 'cancelled_by_business';

export interface BizClient { phone: string; name: string; visits: number; noShows: number; upcoming: number; lastVisit: string | null; note: string }
export interface BizPhoto { id: string; path: string }
export interface StaffInvite { staffId: string; businessId: string; businessNameAr: string; businessNameEn: string; staffName: string }

/** A package sold in the shop; the app tracks the sessions left. */
export interface ClientPackage {
  id: string; phone: string | null; personName: string; serviceId: string; serviceNameAr: string; serviceNameEn: string;
  sessionsTotal: number; sessionsUsed: number; sessionsLeft: number; expiresOn: string | null; note: string; createdAt: string; closed: boolean;
}
export interface PackageInput { phone: string; name: string; serviceId: string; sessions: number; expiresOn?: string | null; note?: string }
