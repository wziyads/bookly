import type { Lang } from '@/i18n';

export type Gender = 'male' | 'female';
export type Serves = 'men' | 'women' | 'both';
export type BookingStatus = 'pending_payment' | 'confirmed' | 'completed' | 'no_show' | 'cancelled_by_customer' | 'cancelled_by_business';
export interface Session { userId: string; phone: string }
export interface Profile { id: string; fullName: string; phone: string | null; gender: Gender | null; locale: Lang; hijriFirst: boolean; consentedAt: string | null; isAdmin: boolean }
export type ProfilePatch = Partial<Pick<Profile, 'fullName' | 'gender' | 'locale' | 'hijriFirst' | 'consentedAt'>>;
export interface City { id: string; slug: string; nameAr: string; nameEn: string }
export interface Category { slug: string; nameAr: string; nameEn: string }
export interface SearchFilters { query?: string; category?: string; cityId?: string; gender?: Gender; femaleStaff?: boolean; maxPrice?: number; day?: string; district?: string; homeVisit?: boolean; minRating?: number; limit?: number; offset?: number }
/** The categories that may turn home visits on (0033's _guard_home_visits). */
export const HOME_VISIT_CATEGORIES: readonly string[] = ['barber', 'event_service'];
/** A district for the filter sheet: the Arabic label (what the filter matches by) and the English one ('' when no business gave it). */
export interface DistrictOption { district: string; districtEn: string }
/** `districtEn` (0063) is optional text a business adds; '' means none, and the Arabic district shows (see `localName`). */
export interface BusinessSummary { id: string; nameAr: string; nameEn: string; categorySlug: string; cityId: string; district: string; districtEn: string; serves: Serves; minPrice: number | null; hasFemaleStaff: boolean; coverPath: string | null }
/** The category whose services are booked for a pet (0037); the booker's gender plays no part there. */
export const PET_CLINIC = 'pet_clinic';
export const isPetClinic = (b: { categorySlug: string }): boolean => b.categorySlug === PET_CLINIC;
export type PetSpecies = 'cat' | 'dog' | 'bird' | 'rabbit' | 'other';
export type PetSex = 'male' | 'female' | 'unknown';
export type PetSize = 'small' | 'medium' | 'large';
export const PET_SPECIES: readonly PetSpecies[] = ['cat', 'dog', 'bird', 'rabbit', 'other'];
export const PET_SEXES: readonly PetSex[] = ['male', 'female', 'unknown'];
export const PET_SIZES: readonly PetSize[] = ['small', 'medium', 'large'];
/** A grooming price per pet size (SAR, VAT included): all three or none. */
export type SizePrices = Record<PetSize, number>;
/** One of the signed-in person's pets; `photoUrl` is viewable (signed, short-lived in live mode). */
export interface Pet { id: string; name: string; species: PetSpecies; breed: string; birthDate: string | null; sex: PetSex; weightKg: number | null; size: PetSize; photoPath: string | null; photoUrl: string | null }
/** A pet to add (no id) or change; left out: no breed, birth date or weight, sex unknown. The photo is set apart, once the pet exists. */
export interface PetInput { id?: string; name: string; species: PetSpecies; breed?: string; birthDate?: string | null; sex?: PetSex; weightKg?: number | null; size: PetSize }
/** A pet's health record (0039): a vaccine, a check-up or a treatment. */
export type PetRecordKind = 'vaccine' | 'checkup' | 'treatment';
export const PET_RECORD_KINDS: readonly PetRecordKind[] = ['vaccine', 'checkup', 'treatment'];
/**
 * One of a pet's health records. Days are YYYY-MM-DD. `addedByOwner`: an older one its owner added (labelled so for
 * clinics too); otherwise `businessId` and the clinic's names say who added it. `editable`: the caller may correct it
 * (the owner their own records; a clinic its own, for 7 days).
 */
export interface PetRecord {
  id: string; petId: string; kind: PetRecordKind; name: string; givenOn: string; nextDue: string | null; note: string;
  addedByOwner: boolean; businessId: string | null; clinicNameAr: string | null; clinicNameEn: string | null; editable: boolean;
  createdAt: string; updatedAt: string;
}
/** A record to add (no id) or correct; left out: no next due day, no note. */
export interface PetRecordInput { id?: string; kind: PetRecordKind; name: string; givenOn: string; nextDue?: string | null; note?: string }
/**
 * `homeVisit`: offered as a home visit (only when the business has home visits on too). `sizePrices`: a pet clinic's
 * price per pet size (present only when set; `price` is then the lowest of them).
 */
export interface Service { id: string; sectionId: string; gender: Gender; nameAr: string; nameEn: string; durationMin: number; price: number; sameGenderStaff: boolean; homeVisit: boolean; sizePrices?: SizePrices | null }
export interface PublicStaff { id: string; sectionId: string; name: string; title: string; titleEn: string; gender: Gender; sectionGender: Gender; photoPath: string | null; serviceIds: string[] }
export interface BusinessDetail extends BusinessSummary { description: string; descriptionEn: string; address: string; phone: string | null; lat: number | null; lng: number | null; closesForPrayer: boolean; prayerMinutes: number; maxDaysAhead: number; cancelFreeHours: number; services: Service[]; staff: PublicStaff[]; shifts: { weekday: number; start: string; end: string; schedule: 'regular' | 'ramadan' }[]; photos: string[];
  /** Home visits on, the travel fee (SAR) added to a home visit, and how far from the business (km, straight line) they go. */
  homeVisits: boolean; homeFee: number; homeRadiusKm: number;
  /** Takes group bookings (event services only). */
  groupBookings: boolean;
  /** A venue's type (null until it says) and amenities; left out for every other category. */
  venueType?: VenueType | null; amenities?: Amenity[];
  /**
   * A venue's site visits (0043): one free visit service per section that takes visitors, booked with the ordinary slot
   * flow and never among `services`. Left out for every other category; empty where the database has none yet.
   */
  siteVisits?: Service[] }
/** A public review: the author's first name only. */
export interface Review { id: string; rating: number; body: string; author: string; serviceNameAr: string; serviceNameEn: string; createdAt: string; reply: string | null; repliedAt: string | null }
export interface OwnerReview extends Review { hidden: boolean }
export interface ReviewSummary { average: number; reviews: number }
/** Why a review is reported (0067). */
export const REVIEW_REPORT_REASONS = ['offensive', 'false_info', 'private_info', 'other'] as const;
export type ReviewReportReason = typeof REVIEW_REPORT_REASONS[number];
/** Why a business is reported (0068). */
export const BUSINESS_REPORT_REASONS = ['photos', 'offensive', 'false_info', 'other'] as const;
export type BusinessReportReason = typeof BUSINESS_REPORT_REASONS[number];
/** The signed-in person's own review of a booking; `hidden`: the app team hid it (it can no longer be deleted). */
export interface MyReview { id: string; rating: number; body: string; createdAt: string; reply: string | null; repliedAt: string | null; hidden: boolean }
/** A day the signed-in person waits for a time on (0069). `told`: a time opened since; the request stays until the day is over. */
export interface MyWaiting {
  id: string; businessId: string; businessNameAr: string; businessNameEn: string; serviceId: string; serviceNameAr: string; serviceNameEn: string;
  staffId: string | null; staffName: string | null; day: string; gender: Gender; atHome: boolean; forSelf: boolean; told: boolean;
}
/** One of the signed-in person's open packages. */
export interface MyPackage { id: string; businessId: string; businessNameAr: string; businessNameEn: string; serviceNameAr: string; serviceNameEn: string; sessionsTotal: number; sessionsLeft: number; expiresOn: string | null }
export interface Slot { start: string; end: string; staffIds: string[] }
/** `atHome`: slots for a home visit, leaving room for the staff member's trip there and back. */
export interface SlotQuery { serviceId: string; day: string; gender: Gender; staffId?: string; atHome?: boolean }
/** The customer's location and address line (at most 300 characters); present means a home visit. */
export interface HomeLocation { lat: number; lng: number; address: string }
/** `petId`: at a pet clinic, the booker's pet the booking is for (then no guest); refused anywhere else. */
export interface BookingInput { serviceId: string; start: string; staffId?: string; guest?: { name: string; gender: Gender; phone?: string }; notes?: string; home?: HomeLocation; petId?: string }
/** A group: everyone starts at once, each with a different staff member, or one after another (each when the previous one ends). */
export type GroupArrangement = 'together' | 'sequence';
/** One person of a group booking. `self` is the booker: booked under the profile's name and gender. */
export interface GroupPerson { serviceId: string; name: string; gender: Gender | null; self: boolean }
/** The start times on `day` (Riyadh) where every person fits; people in booking order. */
export interface GroupQuery { businessId: string; day: string; arrangement: GroupArrangement; people: { serviceId: string; gender: Gender | null }[] }
/** 2–6 people at one business; `start` is the first person's start. */
export interface GroupBookingInput { businessId: string; start: string; arrangement: GroupArrangement; people: GroupPerson[]; notes?: string }
/**
 * `price` is the service's; a home visit adds `travelFee`. A person of a group booking carries the group, how many
 * people it has and its arrangement (all null for a single booking). `busyFrom`: when the staff member leaves for a
 * home visit (the start for a visit in the shop, and wherever the server does not say). `petId`: the pet a pet-clinic
 * booking is for (its name is `personName`); null otherwise, and once the pet is deleted.
 */
export interface MyBooking { id: string; businessId: string; businessNameAr: string; businessNameEn: string; businessPhone: string | null; district: string; districtEn: string; cancelFreeHours: number; serviceNameAr: string; serviceNameEn: string; staffName: string; start: string; end: string; price: number; status: BookingStatus; forSelf: boolean; personName: string; lateCancel: boolean; notes: string; atHome: boolean; travelFee: number; homeAddress: string | null;
  groupId: string | null; groupSize: number | null; groupArrangement: GroupArrangement | null; busyFrom: string; petId: string | null;
  /** A venue's site visit (0043): free and the booker's own; false (or left out) wherever the server does not say. */
  siteVisit?: boolean;
  /** The business's category (null when it cannot be read); colors the booking's tile. */
  categorySlug: string | null }

/** The category booked as a session on a date (0041): wedding halls, istirahas and chalets. */
export const VENUE = 'venue';
export const isVenue = (b: { categorySlug: string }): boolean => b.categorySlug === VENUE;
export type VenueType = 'hall' | 'istiraha' | 'chalet';
export const VENUE_TYPES: readonly VenueType[] = ['hall', 'istiraha', 'chalet'];
/** The fixed amenity tags (0041), in the order the app lists them. */
export type Amenity = 'parking' | 'kitchen' | 'pool' | 'play_area' | 'prayer_room' | 'stage' | 'sound_system' | 'wifi' | 'private_entrance';
export const AMENITIES: readonly Amenity[] = ['parking', 'kitchen', 'pool', 'play_area', 'prayer_room', 'stage', 'sound_system', 'wifi', 'private_entrance'];
/** Weekday or weekend base price, a dated override, or closed that date. */
export type VenuePriceKind = 'weekday' | 'weekend' | 'override' | 'closed';
/** A venue's section (its men's or women's hall) and how many guests it holds; null capacity: not offered yet. */
export interface VenueSection { id: string; gender: Gender; capacity: number | null }
/** A section's base prices in a session (SAR, VAT included). */
export interface VenueSessionPrice { sectionId: string; weekday: number; weekend: number }
/**
 * A named session with Riyadh wall-clock times (HH:MM); an end not after the start is the next day (equal: 24 hours).
 * `prices`: the sections offered in it; `fromPrice`: the lowest base price of an offered section (null when none).
 */
export interface VenueSession { id: string; nameAr: string; nameEn: string; start: string; end: string; active: boolean; prices: VenueSessionPrice[]; fromPrice: number | null }
/** An add-on, priced per booking or per guest (SAR, VAT included). */
export interface VenueAddon { id: string; nameAr: string; nameEn: string; price: number; perGuest: boolean; active: boolean }
/** One version of a venue's terms; the newest is current, and a version never changes. */
export interface VenueTerms { id: string; version: number; body: string; createdAt: string }
/** What the business page and the booking flow show of a venue: its sections, active sessions and add-ons, current terms. */
export interface VenueDetails { sections: VenueSection[]; sessions: VenueSession[]; addons: VenueAddon[]; terms: VenueTerms | null }
/** Why a section is not free in a session on a date. */
export type VenueUnavailableReason = 'unavailable' | 'too_soon' | 'too_far' | 'closed' | 'taken';
/** One offered section in one active session on a date: its price that day and whether it is free. Times are ISO. */
export interface VenueAvailabilityRow {
  sessionId: string; sessionNameAr: string; sessionNameEn: string; startTime: string; endTime: string; start: string; end: string;
  sectionId: string; sectionGender: Gender; capacity: number; price: number | null; priceKind: VenuePriceKind; free: boolean;
  reason: VenueUnavailableReason | null;
}
/** A line of a venue booking's price, as stored with it (it never follows later changes). */
export type VenuePriceLine =
  | { type: 'section'; sectionId: string; gender: Gender; priceKind: VenuePriceKind; amount: number }
  | { type: 'addon'; addonId: string; nameAr: string; nameEn: string; unitPrice: number; perGuest: boolean; quantity: number; amount: number };
/**
 * A session to book: one date, one or more of its free sections, the guests (at most their capacity), add-ons, the current
 * terms (null only when the venue has none) and the total the customer was shown (refused when it changed: price_changed).
 */
export interface VenueBookingInput {
  businessId: string; day: string; sessionId: string; sectionIds: string[]; guests: number; addonIds: string[]; termsId: string | null;
  notes?: string; expectedTotal: number;
}
/** One of the signed-in person's venue bookings. `day` is the session's date (it may end the next day). */
export interface VenueBooking {
  id: string; businessId: string; businessNameAr: string; businessNameEn: string; businessPhone: string | null; district: string; districtEn: string;
  venueType: VenueType | null; cancelFreeHours: number; sessionId: string; sessionNameAr: string; sessionNameEn: string; day: string;
  start: string; end: string; status: BookingStatus; guests: number; priceLines: VenuePriceLine[]; total: number; notes: string;
  termsId: string | null; termsVersion: number | null; termsAcceptedAt: string | null; lateCancel: boolean; cancelledAt: string | null;
  createdAt: string;
}
