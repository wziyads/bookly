import { toLatinDigits } from '@/lib/digits';

import {
  PET_CLINIC, type Amenity, type BookingStatus, type Gender, type PetSex, type PetSize, type PetSpecies, type Serves, type SizePrices, type VenueAddon,
  type VenuePriceLine, type VenueSection, type VenueSession, type VenueTerms, type VenueType,
} from './types';
import type { VenueOverride } from './venue';

export type { VenueAddonInput, VenueOverride, VenueOverrideInput, VenueSessionInput } from './venue';

/** A veterinary licence as the database keeps it (0037): Arabic digits made Latin, spaces removed. */
export const cleanLicence = (s: string | null | undefined): string => toLatinDigits(s ?? '').replace(/\s/g, '');
/** What a cleaned licence must look like (pet clinics only): letters, digits, - and /, 3 to 30. */
export const VET_LICENCE = /^[A-Za-z0-9/-]{3,30}$/;

/** `closed`: the owner closed it for good (0066); nothing changes it afterwards. */
export type BusinessStatus = 'pending' | 'approved' | 'rejected' | 'suspended' | 'closed';

/** What closing a business would do (the owner's confirmation): its upcoming bookings (a group once, hall bookings too) and packages with sessions left. */
export interface ClosingSummary { upcoming: number; packages: number }
export type BizRole = 'owner' | 'staff';

/** `categorySlug`: the business's category, so business mode knows a venue at once; null when it could not be read. */
export interface MyBusiness {
  id: string; nameAr: string; nameEn: string; status: BusinessStatus; role: BizRole; staffId: string | null; statusNote: string;
  categorySlug: string | null;
}

/** `vetLicence`: a pet clinic's veterinary licence (required there, refused anywhere else). */
export interface NewBusiness {
  nameAr: string; nameEn: string; categorySlug: string; cityId: string; serves: Serves;
  crNumber: string; district: string; address: string; phone: string; vetLicence?: string;
}

export interface BizSettings {
  id: string; nameAr: string; nameEn: string; description: string; descriptionEn: string; district: string; districtEn: string; address: string;
  phone: string | null; lat: number | null; lng: number | null; categorySlug: string; cityId: string; serves: Serves;
  crNumber: string; status: BusinessStatus; hideStaffPhotos: boolean; closesForPrayer: boolean; prayerMinutes: number;
  jumuahMinutes: number; slotIntervalMin: number; minNoticeMin: number; maxDaysAhead: number; cancelFreeHours: number;
  /** Home visits (barbers and event services only): radius 1–50 km, travel fee 0–500 SAR, travel time 0–120 minutes each way. */
  homeVisits: boolean; homeRadiusKm: number; homeFee: number; homeTravelMin: number;
  /** Group bookings (event services only). */
  groupBookings: boolean;
  /** A pet clinic's veterinary licence (null elsewhere); the owner may change it only while the business is pending or rejected. */
  vetLicence: string | null;
  sections: { id: string; gender: Gender }[];
}
type Sections = Pick<BizSettings, 'categorySlug' | 'sections'>;
/**
 * The sections a new staff member, service or room may go in. A pet clinic runs in one section (staff and services
 * must share one to be linked): the men's when there is one, else the first by id. Elsewhere every section.
 */
export function editorSections(s: Sections): BizSettings['sections'] {
  if (s.categorySlug !== PET_CLINIC) return s.sections;
  const one = s.sections.find((x) => x.gender === 'male') ?? [...s.sections].sort((a, b) => a.id.localeCompare(b.id))[0];
  return one ? [one] : [];
}
/** Where a new staff member, service or room goes unless the owner picks another section. */
export const defaultSectionId = (s: Sections): string => editorSections(s)[0]?.id ?? '';

/** The identity details (Arabic name, CR, licence) are the owner's to change only while pending or rejected; fixed once approved and while suspended. */
export const identityLocked = (s: BusinessStatus): boolean => s === 'approved' || s === 'suspended';

/** What an owner may change from the app; the rest needs an admin once approved or suspended (the Arabic name, CR and licence too). */
export type SettingsPatch = Partial<Omit<BizSettings, 'id' | 'categorySlug' | 'cityId' | 'serves' | 'status' | 'sections'>>;

export interface BizService {
  id: string; sectionId: string; nameAr: string; nameEn: string; durationMin: number; bufferMin: number; price: number;
  sameGenderStaff: boolean; throughPrayer: boolean; needsRoom: boolean; active: boolean; staffIds: string[];
  /** Offered as a home visit (when the business has home visits on). */
  homeVisit: boolean;
  /** A pet clinic's price per pet size (null for one price); `price` is then the lowest of them. */
  sizePrices: SizePrices | null;
}
/** Leaving out `homeVisit` or `sizePrices` keeps what is saved (off and none for a new service); null clears size prices. */
export type ServiceInput = Omit<BizService, 'id' | 'active' | 'homeVisit' | 'sizePrices'> & { id?: string; homeVisit?: boolean; sizePrices?: SizePrices | null };

export interface BizStaff {
  id: string; sectionId: string; name: string; title: string; titleEn: string; phone: string | null; gender: Gender;
  showPhoto: boolean; photoPath: string | null; active: boolean; linked: boolean; serviceIds: string[];
}
/** `titleEn` (0071): left out keeps what is saved (empty for a new member); the backend ignores it when it cannot store it. `gender`: at a pet clinic the one chosen (kept by the database); elsewhere a staff member's gender is their section's. */
export type StaffInput = Pick<BizStaff, 'sectionId' | 'name' | 'title' | 'phone' | 'showPhoto' | 'serviceIds'> & { id?: string; gender?: Gender; titleEn?: string };

export interface BizRoom { id: string; sectionId: string; name: string; active: boolean }
export interface RoomInput { id?: string; sectionId: string; name: string }

export type Schedule = 'regular' | 'ramadan';
/** Wall times are HH:MM in Riyadh; an end before the start runs past midnight. */
export interface ShiftRow { staffId: string; schedule: Schedule; weekday: number; start: string; end: string }
export type ShiftTimes = Omit<ShiftRow, 'staffId' | 'schedule'>;
export interface ShiftOverride { id: string; staffId: string; day: string; start: string; end: string }
/** staffId null means the whole business is closed. */
export interface TimeOff { id: string; staffId: string | null; startsAt: string; endsAt: string; reason: string }

/**
 * The booked pet's basics (0037), for the owner and the booking's own staff member; a client's history has the kind only
 * (the rest null).
 */
export interface BizPet { species: PetSpecies; breed: string | null; size: PetSize | null; sex: PetSex | null; birthDate: string | null }

export interface BizBooking {
  id: string; serviceId: string; serviceNameAr: string; serviceNameEn: string; staffId: string; staffName: string;
  roomId: string | null; start: string; end: string; busyUntil: string; status: BookingStatus; source: 'app' | 'walk_in';
  /** `personGender` may be missing on a pet's booking (the booker's gender plays no part at a pet clinic). */
  personFirstName: string; personName: string | null; personPhone: string | null; personGender: Gender | null;
  notes: string | null; price: number; lateCancel: boolean; conflict: boolean;
  /** A home visit: the travel fee, and the address and location (null unless the caller is the owner or the booking's staff). */
  atHome: boolean; travelFee: number; homeAddress: string | null; homeLat: number | null; homeLng: number | null;
  /** When the staff member is busy from: the start, or for a home visit when they leave. */
  busyFrom: string;
  /** A person of a group booking: the group and how many people it has (null for a single booking). */
  groupId: string | null; groupSize: number | null;
  /** A pet clinic's booking: the pet (its name is the person's name) and, when the caller may see them, its basics. */
  petId?: string | null; pet?: BizPet | null;
  /** A venue's site visit (0043): free, the booker's own; false (or left out) wherever the server does not say. */
  siteVisit?: boolean;
}
export interface BookingsOptions { staffId?: string; includeCancelled?: boolean }
/** `size` is for a size-priced service (a pet clinic's): the walk-in is charged that size's price. */
export interface WalkInInput { serviceId: string; staffId: string; start?: string; name?: string; phone?: string; size?: PetSize }
export type BizStatus = 'completed' | 'no_show' | 'cancelled_by_business';

/** `visitor`: every booking counted for them at this business is a site visit (0054); they are tagged «زائر». */
export interface BizClient {
  phone: string; name: string; visits: number; noShows: number; upcoming: number; lastVisit: string | null; note: string; visitor: boolean;
}
export interface BizPhoto { id: string; path: string }
export interface StaffInvite { staffId: string; businessId: string; businessNameAr: string; businessNameEn: string; staffName: string }

/** A package sold in the shop; the app tracks the sessions left. */
export interface ClientPackage {
  id: string; phone: string | null; personName: string; serviceId: string; serviceNameAr: string; serviceNameEn: string;
  sessionsTotal: number; sessionsUsed: number; sessionsLeft: number; expiresOn: string | null; note: string; createdAt: string; closed: boolean;
}
export interface PackageInput { phone: string; name: string; serviceId: string; sessions: number; expiresOn?: string | null; note?: string }

/** How long a site visit lasts, in minutes (0043). */
export const SITE_VISIT_MINUTES = [30, 45, 60] as const;
/**
 * A venue's site visits as its owner set them (0043): on while any section's visit is offered, its length, and the staff
 * who receive visitors (each in their own section). `supported` false: nothing to set (not a venue, or a database
 * without site visits yet).
 */
export interface SiteVisitSettings { supported: boolean; on: boolean; minutes: number; staffIds: string[] }
/** Switching visits on (a length of 30, 45 or 60 minutes and at least one of the venue's active staff) or off. */
export interface SiteVisitInput { on: boolean; minutes: number; staffIds: string[] }
/** Nothing to set: what a business that is not a venue (or a database before 0043) answers. */
export const NO_SITE_VISITS: SiteVisitSettings = { supported: false, on: false, minutes: 30, staffIds: [] };

/** A venue's whole configuration for its owner and staff (0041): inactive sessions and add-ons too, every dated override, the current terms. */
export interface VenueConfig {
  venueType: VenueType | null; amenities: Amenity[]; sections: VenueSection[]; sessions: VenueSession[]; overrides: VenueOverride[];
  addons: VenueAddon[]; terms: VenueTerms | null;
}
/** A venue booking as the business sees it: the name, number and notes for the owner only (staff: the first name). */
export interface BizVenueBooking {
  id: string; sessionId: string; sessionNameAr: string; sessionNameEn: string; day: string; start: string; end: string; status: BookingStatus;
  personFirstName: string; personName: string | null; personPhone: string | null; guests: number; priceLines: VenuePriceLine[]; total: number;
  notes: string | null; termsVersion: number | null; termsAcceptedAt: string | null; lateCancel: boolean; cancelledAt: string | null; createdAt: string;
}
