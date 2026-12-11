import type { AdminBackend } from './adminBackend';
import type { BusinessBackend } from './bizBackend';
import type {
  BookingInput, BusinessDetail, DistrictOption, Gender, BusinessSummary, Category, City, GroupBookingInput, GroupQuery, MyBooking, Profile, ProfilePatch,
  BusinessReportReason, MyPackage, MyWaiting, MyReview, Pet, PetInput, PetRecord, PetRecordInput, Review, ReviewReportReason, ReviewSummary, SearchFilters, Session, Slot, SlotQuery,
  VenueAvailabilityRow, VenueBooking, VenueBookingInput, VenueDetails, VenueTerms,
} from './types';

/** The only way screens reach data. Every method rejects with AppError only. */
export interface Backend {
  readonly mode: 'demo' | 'live';
  /**
   * What this backend can store. `enText`: a business's district and description in English (0063). The live backend has it
   * only once 0063 is pushed (EN_TEXT_LIVE); the settings form shows the English fields only when it is true.
   * `closeBusiness`: an owner can close a business for good (0065 and 0066; CLOSE_BUSINESS_LIVE); only then does the app show the
   * close button, the admin's closed tab and the "close it first" text.
   * `reviewReports`: reviews can be reported, deleted by their author, and decided on by the admins (0067; REVIEW_REPORTS_LIVE);
   * only then does the app show the report button, the author's own review, the rule under the form, and the admin's report tools.
   * `businessReports`: a business's page can be reported and the admins decide (0068; BUSINESS_REPORTS_LIVE); only then does the app
   * show the report button on the business page and the admin's reported list, card and "see its page" button.
   * `waiting`: a customer can ask to be told when a time opens on a full day (0069; WAITING_LIVE); only then does the app show the
   * button on the time step and the waiting days in My bookings.
   * `staffTitleEn`: a team member's job title in English (0071; STAFF_TITLE_EN_LIVE); only then does the staff editor show the field.
   */
  readonly capabilities: { readonly enText: boolean; readonly closeBusiness: boolean; readonly reviewReports: boolean; readonly businessReports: boolean; readonly waiting: boolean; readonly staffTitleEn: boolean };
  /** Business mode (owners and linked staff). */
  readonly biz: BusinessBackend;
  /** Admin mode (admin accounts only). */
  readonly admin: AdminBackend;
  getSession(): Promise<Session | null>;
  onAuthChange(cb: (s: Session | null) => void): () => void;
  requestCode(phone: string): Promise<void>; // phone already normalised
  verifyCode(phone: string, code: string): Promise<Session>; // wrong code -> 'bad_code'
  signOut(): Promise<void>;
  getProfile(): Promise<Profile>;
  updateProfile(patch: ProfilePatch): Promise<Profile>;
  listCities(): Promise<City[]>;
  listCategories(): Promise<Category[]>;
  searchBusinesses(f: SearchFilters): Promise<BusinessSummary[]>;
  /** The districts of a city's listed businesses, one option per spelling-insensitive key, in server order (at most 100); the Arabic label is what a search matches by. */
  searchDistricts(cityId: string): Promise<DistrictOption[]>;
  getBusiness(id: string): Promise<BusinessDetail>; // missing or not approved -> 'not_found'
  slotsOnDate(q: SlotQuery): Promise<Slot[]>;
  createBooking(input: BookingInput): Promise<string>; // booking id
  /** Group starts (ISO, sorted) on the day; 'invalid', 'group_unavailable'; a person without a gender gets none. */
  groupSlots(q: GroupQuery): Promise<string[]>;
  /** Books every person or none; resolves to the group id. Cancelling any person cancels the upcoming group. */
  createGroupBooking(input: GroupBookingInput): Promise<string>;
  /** One page (at most `MY_BOOKINGS_PAGE` rows) of the signed-in person's bookings, `offset` rows in; upcoming soonest first, past latest first. */
  myBookings(upcoming: boolean, offset?: number): Promise<MyBooking[]>;
  cancelBooking(id: string): Promise<void>;
  /** Viewable URLs for photo paths (signed, short-lived in live mode); a path that cannot be read is left out. */
  photoUrls(paths: string[]): Promise<Record<string, string>>;
  /** Each business's earliest bookable start (ISO) for that gender within 7 days; businesses without one are left out. */
  nextFreeSlots(businessIds: string[], gender: Gender): Promise<Record<string, string>>;
  /** This device's Expo push token for the signed-in user (a token moves to whoever registers it last). */
  registerPushToken(token: string, platform: 'ios' | 'android'): Promise<void>;
  unregisterPushToken(token: string): Promise<void>;
  /** Visible reviews of a listed business, newest first, 20 at a time. */
  businessReviews(businessId: string, offset?: number): Promise<Review[]>;
  /** Average (one decimal) and count per business; businesses without reviews are left out. */
  reviewSummaries(businessIds: string[]): Promise<Record<string, ReviewSummary>>;
  /** The signed-in person's bookings they may review now. */
  reviewableBookings(): Promise<string[]>;
  /** 1–5 stars, optional text ≤ 500; 'not_reviewable', 'already_reviewed'. */
  submitReview(bookingId: string, rating: number, body: string): Promise<void>;
  /**
   * Reports a review that the signed-in person can see (a customer, or the business's owner or staff). 'invalid' for another
   * reason, 'not_found' when they cannot see it, 'forbidden' for their own without a reply (the business's reply
   * to it can be reported), 'too_many_reports' past 20 in 24 hours. Reporting the
   * same review again resolves and changes nothing. The admins are told; nobody learns who reported.
   */
  reportReview(reviewId: string, reason: ReviewReportReason): Promise<void>;
  /**
   * Reports an approved business's page. 'invalid' for another reason, 'not_found' unless the business is approved, 'forbidden' for its
   * owner and linked staff, 'too_many_reports' past 20 in 24 hours. Reporting again while the earlier report is open resolves and
   * changes nothing; once it was handled, a new report counts. The admins are told once; nobody learns who reported.
   */
  reportBusiness(businessId: string, reason: BusinessReportReason): Promise<void>;
  /**
   * Is every start of that day taken by a booking (and not closed for another reason)? For visitors too: it says no more than an
   * empty slot list does.
   */
  dayIsFull(q: SlotQuery): Promise<boolean>;
  /**
   * Asks to be told when a time opens on a full day; resolves to the request's id (the same one when it is already open). 'invalid'
   * for a staff member who does not offer the service, 'times_open' when the day has times (load them again), 'not_full' when the
   * day is closed for another reason, 'too_many_waiting' past ten days. Asking again after being told is a new request.
   */
  waitForDay(q: SlotQuery & { forSelf: boolean }): Promise<string>;
  /** Stops waiting; someone else's request, or one that is gone, does nothing. */
  stopWaiting(id: string): Promise<void>;
  /** The signed-in person's own requests from today on, the soonest day first; a day they booked meanwhile is not listed. */
  myWaiting(): Promise<MyWaiting[]>;
  /** The signed-in person's own review of that booking (a group's review from any of its people), or null. */
  myReview(bookingId: string): Promise<MyReview | null>;
  /** Deletes the signed-in person's own review and the reply to it: 'not_found' for anyone else's, 'forbidden' once the app team hid it. */
  deleteMyReview(reviewId: string): Promise<void>;
  /** The signed-in person's open packages (bought in the shop, matched by their number). */
  myPackages(): Promise<MyPackage[]>;
  /** Deletes the signed-in person's account and signs out; 'owns_business' while they own a business. */
  deleteAccount(): Promise<void>;
  /** The signed-in person's pets (no one else may read them), oldest first, each with a viewable photo URL. */
  listPets(): Promise<Pet[]>;
  /** Adds or changes one of their pets: 'name_required', 'too_long', 'invalid', 'too_many_pets' (more than 20), 'not_found'. */
  savePet(input: PetInput): Promise<Pet>;
  /** Deletes one of their pets and its photo; its past bookings keep its name only. */
  deletePet(id: string): Promise<void>;
  /** Sets (from a local image) or removes the photo of one of their pets, once the pet exists. */
  uploadPetPhoto(petId: string, localUri: string | null): Promise<void>;
  /** The health records of one of their pets (0039), newest first; 'not_your_pet' for any other pet. */
  petRecords(petId: string): Promise<PetRecord[]>;
  /**
   * Adds an older record to one of their pets (labelled "added by owner"), or corrects one they added; resolves to its
   * id. 'name_required', 'too_long', 'invalid', 'not_your_pet', 'not_found', 'forbidden' (a clinic's record).
   */
  savePetRecord(petId: string, input: PetRecordInput): Promise<string>;
  /** Deletes any record of one of their pets, a clinic's too; 'not_found' otherwise. */
  deletePetRecord(id: string): Promise<void>;
  /**
   * A venue's sections (with their capacity), active sessions (with base prices and the "from" price), active add-ons and
   * current terms (0041). Read only for a venue, so no other business depends on 0041.
   */
  getVenue(businessId: string): Promise<VenueDetails>;
  /** Each active session's offered sections on a day, with that day's price and whether free; none for what is not a listed venue. */
  venueAvailability(businessId: string, day: string): Promise<VenueAvailabilityRow[]>;
  /** Books a session for the signed-in customer, confirmed at once; resolves to its id. Refusals in create_venue_booking's order. */
  createVenueBooking(input: VenueBookingInput): Promise<string>;
  /** The signed-in person's venue bookings: upcoming soonest first, or the rest latest first. */
  myVenueBookings(upcoming: boolean, offset?: number): Promise<VenueBooking[]>;
  /** The customer cancels before the start ('too_late' after); late inside the venue's free-cancel hours. */
  cancelVenueBooking(id: string): Promise<void>;
  /**
   * One version of a venue's terms by its id (a booking's accepted version): readable while the venue is visible; null
   * when it cannot be read.
   */
  venueTerms(id: string): Promise<VenueTerms | null>;
}

/** Rows per page of the customer's booking lists (the server caps a page at 100). */
export const MY_BOOKINGS_PAGE = 50;

/** What an Expo push token looks like; the database checks the same. */
export const PUSH_TOKEN = /^Expo(nent)?PushToken\[[^\]]{8,}\]$/;
