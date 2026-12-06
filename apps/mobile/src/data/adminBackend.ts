import type { AdminBusiness, AdminBusinessReport, AdminCity, AdminPeriod, AdminReview, AdminStatus, CityInput, ReviewedDetails } from './adminTypes';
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
  /**
   * Newest first; `hidden` narrows to hidden or shown ones; `reported` (0067) to those with an open report, the oldest report first.
   */
  listReviews(hidden?: boolean, offset?: number, reported?: boolean): Promise<AdminReview[]>;
  /** Also marks the review's open reports handled. */
  setReviewHidden(id: string, hidden: boolean): Promise<void>;
  /** The review stays as it is; its open reports are marked handled (0067). */
  keepReview(id: string): Promise<void>;
  /** Clears the business's reply, leaving the customer's review; marks the open reports handled (0067). */
  removeReviewReply(id: string): Promise<void>;
  /**
   * Stops the review's author from writing reviews (and hides all they wrote), or lets them again; unblocking shows nothing by
   * itself (0067). It takes the review, so the app never holds the author's id.
   */
  setReviewerBlocked(id: string, blocked: boolean): Promise<void>;
  /** Approved businesses with open reports, the oldest open report first (0068; BUSINESS_REPORTS_LIVE). */
  listBusinessReports(): Promise<AdminBusinessReport[]>;
  /** The business stays as it is; its open reports are marked handled (0068). 'not_found' for no such business. A status decision also handles them. */
  keepBusiness(id: string): Promise<void>;
}
