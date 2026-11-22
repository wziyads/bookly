import type { Lang } from '@/i18n';

export type Gender = 'male' | 'female';
export type Serves = 'men' | 'women' | 'both';
export type BookingStatus = 'pending_payment' | 'confirmed' | 'completed' | 'no_show' | 'cancelled_by_customer' | 'cancelled_by_business';
export interface Session { userId: string; phone: string }
export interface Profile { id: string; fullName: string; phone: string | null; gender: Gender | null; locale: Lang; hijriFirst: boolean; consentedAt: string | null; isAdmin: boolean }
export type ProfilePatch = Partial<Pick<Profile, 'fullName' | 'gender' | 'locale' | 'hijriFirst' | 'consentedAt'>>;
export interface City { id: string; slug: string; nameAr: string; nameEn: string }
export interface Category { slug: string; nameAr: string; nameEn: string }
export interface SearchFilters { query?: string; category?: string; cityId?: string; gender?: Gender; femaleStaff?: boolean; maxPrice?: number; day?: string; limit?: number; offset?: number }
export interface BusinessSummary { id: string; nameAr: string; nameEn: string; categorySlug: string; cityId: string; district: string; serves: Serves; minPrice: number | null; hasFemaleStaff: boolean; coverPath: string | null }
/** `homeVisit`: offered as a home visit (only when the business has home visits on too). */
export interface Service { id: string; sectionId: string; gender: Gender; nameAr: string; nameEn: string; durationMin: number; price: number; sameGenderStaff: boolean; homeVisit: boolean }
export interface PublicStaff { id: string; sectionId: string; name: string; title: string; gender: Gender; sectionGender: Gender; photoPath: string | null; serviceIds: string[] }
export interface BusinessDetail extends BusinessSummary { description: string; address: string; phone: string | null; lat: number | null; lng: number | null; closesForPrayer: boolean; prayerMinutes: number; maxDaysAhead: number; cancelFreeHours: number; services: Service[]; staff: PublicStaff[]; shifts: { weekday: number; start: string; end: string; schedule: 'regular' | 'ramadan' }[]; photos: string[];
  /** Home visits on, the travel fee (SAR) added to a home visit, and how far from the business (km, straight line) they go. */
  homeVisits: boolean; homeFee: number; homeRadiusKm: number;
  /** Takes group bookings (event services only). */
  groupBookings: boolean }
/** A public review: the author's first name only. */
export interface Review { id: string; rating: number; body: string; author: string; serviceNameAr: string; serviceNameEn: string; createdAt: string; reply: string | null; repliedAt: string | null }
export interface OwnerReview extends Review { hidden: boolean }
export interface ReviewSummary { average: number; reviews: number }
/** One of the signed-in person's open packages. */
export interface MyPackage { id: string; businessId: string; businessNameAr: string; businessNameEn: string; serviceNameAr: string; serviceNameEn: string; sessionsTotal: number; sessionsLeft: number; expiresOn: string | null }
export interface Slot { start: string; end: string; staffIds: string[] }
/** `atHome`: slots for a home visit, leaving room for the staff member's trip there and back. */
export interface SlotQuery { serviceId: string; day: string; gender: Gender; staffId?: string; atHome?: boolean }
/** The customer's location and address line (at most 300 characters); present means a home visit. */
export interface HomeLocation { lat: number; lng: number; address: string }
export interface BookingInput { serviceId: string; start: string; staffId?: string; guest?: { name: string; gender: Gender; phone?: string }; notes?: string; home?: HomeLocation }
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
 * home visit (the start for a visit in the shop, and wherever the server does not say).
 */
export interface MyBooking { id: string; businessId: string; businessNameAr: string; businessNameEn: string; businessPhone: string | null; district: string; cancelFreeHours: number; serviceNameAr: string; serviceNameEn: string; staffName: string; start: string; end: string; price: number; status: BookingStatus; forSelf: boolean; personName: string; lateCancel: boolean; notes: string; atHome: boolean; travelFee: number; homeAddress: string | null;
  groupId: string | null; groupSize: number | null; groupArrangement: GroupArrangement | null; busyFrom: string }
