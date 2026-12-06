import type { BusinessStatus } from './bizTypes';
import type { BusinessReportReason, ReviewReportReason, Serves, VenueType } from './types';

/** What an admin may set; a business only becomes pending by registering. */
export type AdminStatus = 'approved' | 'rejected' | 'suspended';
export type PeriodKind = 'ramadan' | 'eid_fitr' | 'eid_adha';

export interface AdminBusiness {
  id: string; nameAr: string; nameEn: string; categorySlug: string; cityId: string; district: string; districtEn: string; serves: Serves;
  status: BusinessStatus; statusNote: string; crNumber: string; phone: string | null; ownerName: string; ownerPhone: string | null;
  services: number; staff: number; photos: number; upcoming: number; createdAt: string;
  /** When the status last changed; set on a resubmission, so a pending business with it is a resubmitted one (null at first sign-up). */
  statusChangedAt: string | null;
  /** A pet clinic's veterinary licence, shown next to the CR (null elsewhere). */
  vetLicence: string | null;
  /** A venue's type (null elsewhere, and until the venue says). */
  venueType: VenueType | null;
}
/** A pending business with a status stamp was sent back for review after a rejection (a first sign-up has none). */
export const isResubmitted = (b: Pick<AdminBusiness, 'status' | 'statusChangedAt'>): boolean => b.status === 'pending' && b.statusChangedAt !== null;
/** The identity details an admin approves: what the detail screen showed, '' for no licence (0052 refuses an approval once they changed). */
export interface ReviewedDetails { nameAr: string; crNumber: string; vetLicence: string }
export const reviewedDetails = (b: Pick<AdminBusiness, 'nameAr' | 'crNumber' | 'vetLicence'>): ReviewedDetails =>
  ({ nameAr: b.nameAr, crNumber: b.crNumber, vetLicence: b.vetLicence ?? '' });
export interface AdminReview { id: string; businessId: string; businessNameAr: string; businessNameEn: string; rating: number; body: string; author: string; createdAt: string; reply: string | null; hidden: boolean;
  /** The reviewed visit's service; '' when unknown. */
  serviceNameAr: string; serviceNameEn: string;
  /** Open reports and their distinct reasons (0067; none before it), and whether the author is stopped from reviewing. */
  reports: number; reasons: ReviewReportReason[]; authorBlocked: boolean }
/** An approved business with open reports (0068): how many, and their distinct reasons. Never who reported. */
export interface AdminBusinessReport { businessId: string; nameAr: string; nameEn: string; reports: number; reasons: BusinessReportReason[] }
export interface AdminPeriod { id: string; kind: PeriodKind; hijriYear: number; startsOn: string; endsOn: string; adjusted: boolean }
export interface AdminCity { id: string; slug: string; nameAr: string; nameEn: string; lat: number; lng: number }
export interface CityInput { id?: string; slug: string; nameAr: string; nameEn: string; lat: number; lng: number }

/** Limits shared by demo and live (the database enforces the same). */
export const ADMIN_LIMITS = { noteMax: 300, periodMoveDays: 3, saudi: { lat: [16, 33], lng: [34, 56] }, slug: /^[a-z0-9-]{2,40}$/ } as const;
