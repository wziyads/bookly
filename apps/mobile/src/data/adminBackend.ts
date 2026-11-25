import type { AdminBusiness, AdminCity, AdminPeriod, AdminReview, AdminStatus, CityInput, ReviewedDetails } from './adminTypes';
import type { BusinessStatus } from './bizTypes';

/** Admin mode (accounts with profiles.is_admin). Every call by anyone else is 'forbidden'; signed out, 'auth_required'. */
export interface AdminBackend {
  /** Pending first (oldest first), then by Arabic name. */
  listBusinesses(status?: BusinessStatus): Promise<AdminBusiness[]>;
  /**
   * Rejected and suspended need a reason ('note_required', at most 300 characters); approving clears it.
   * `seen`: the details the admin approves; an approval of a business whose details no longer match is 'details_changed'.
   */
  setBusinessStatus(id: string, status: AdminStatus, note?: string, seen?: ReviewedDetails): Promise<void>;
  /** Ramadan and Eid periods, ordered by start. */
  listPeriods(): Promise<AdminPeriod[]>;
  /** Moves of at most 3 days; Ramadan 29–30 days, Eid 1–5; no overlap ('period_overlap'). */
  setPeriod(id: string, startsOn: string, endsOn: string): Promise<void>;
  listCities(): Promise<AdminCity[]>;
  /** New city or moved coordinates: live mode computes and sends its prayer times. Returns the city id. */
  saveCity(input: CityInput): Promise<string>;
  /** Names only; the three categories are fixed. */
  saveCategory(slug: string, nameAr: string, nameEn: string): Promise<void>;
  /** Newest first; `hidden` narrows to hidden or shown ones. */
  listReviews(hidden?: boolean, offset?: number): Promise<AdminReview[]>;
  setReviewHidden(id: string, hidden: boolean): Promise<void>;
}
