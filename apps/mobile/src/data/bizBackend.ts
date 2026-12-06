import type { Amenity, OwnerReview, PetRecord, PetRecordInput, VenueType } from './types';
import type {
  BizVenueBooking, VenueAddonInput, VenueConfig, VenueOverrideInput, VenueSessionInput,
  BizBooking, BizClient, ClosingSummary, BizRoom, BizService, BizSettings, BizStaff, BizStatus, BookingsOptions, MyBusiness, NewBusiness, RoomInput, Schedule, ServiceInput, SettingsPatch, ShiftOverride, ShiftRow, ShiftTimes, StaffInput, StaffInvite, TimeOff, WalkInInput, BizPhoto, ClientPackage, PackageInput,
  SiteVisitInput, SiteVisitSettings,
} from './bizTypes';

/** Business mode's data. Every method rejects with AppError only. Times are ISO strings, days YYYY-MM-DD. */
export interface BusinessBackend {
  myBusinesses(): Promise<MyBusiness[]>;
  registerBusiness(input: NewBusiness): Promise<string>;
  getSettings(businessId: string): Promise<BizSettings>;
  updateSettings(businessId: string, patch: SettingsPatch): Promise<BizSettings>;
  /** The owner sends a rejected business back for review (it becomes pending); anything else is `invalid`. */
  resubmit(businessId: string): Promise<void>;
  /**
   * Owner only ('forbidden' for anyone else). What closing would cancel and leave open: upcoming bookings (confirmed or
   * awaiting payment, starting later; a group once; hall bookings too) and packages with sessions left.
   */
  closingSummary(businessId: string): Promise<ClosingSummary>;
  /**
   * Owner only: closes the business for good, from any status ('invalid_transition' when already closed, 'forbidden' for anyone
   * else). Its upcoming bookings are cancelled and each customer told; resolves to how many were cancelled (as closingSummary
   * counts). Nothing reopens it: it can no longer be edited, and an admin cannot change it.
   */
  closeBusiness(businessId: string): Promise<number>;

  /** The business's services; a venue's site visits (0043) are never among them. */
  listServices(businessId: string): Promise<BizService[]>;
  saveService(businessId: string, input: ServiceInput): Promise<BizService>;
  setServiceActive(serviceId: string, active: boolean): Promise<void>;
  deleteService(serviceId: string): Promise<void>; // 'in_use' once booked

  listStaff(businessId: string): Promise<BizStaff[]>;
  saveStaff(businessId: string, input: StaffInput): Promise<BizStaff>; // gender follows the section
  setStaffActive(staffId: string, active: boolean): Promise<void>;
  deleteStaff(staffId: string): Promise<void>;

  listRooms(businessId: string): Promise<BizRoom[]>;
  saveRoom(businessId: string, input: RoomInput): Promise<BizRoom>;
  setRoomActive(roomId: string, active: boolean): Promise<void>;
  deleteRoom(roomId: string): Promise<void>;

  listShifts(businessId: string): Promise<ShiftRow[]>;
  setShifts(staffId: string, schedule: Schedule, rows: ShiftTimes[]): Promise<void>;
  listOverrides(businessId: string, fromDay: string, toDay: string): Promise<ShiftOverride[]>;
  addOverride(o: Omit<ShiftOverride, 'id'>): Promise<void>;
  deleteOverride(id: string): Promise<void>;
  listTimeOff(businessId: string, from: string, to: string): Promise<TimeOff[]>;
  addTimeOff(businessId: string, t: Omit<TimeOff, 'id'>): Promise<void>;
  deleteTimeOff(id: string): Promise<void>;

  bookings(businessId: string, from: string, to: string, opts?: BookingsOptions): Promise<BizBooking[]>;
  addWalkIn(input: WalkInInput): Promise<string>;
  setStatus(bookingId: string, status: BizStatus): Promise<void>;

  clients(businessId: string, search?: string, offset?: number): Promise<BizClient[]>;
  /** Every review of the business, hidden ones marked (owner and linked staff). */
  reviews(businessId: string, offset?: number): Promise<OwnerReview[]>;
  /** Owner only; replaces an earlier reply. */
  replyToReview(reviewId: string, reply: string): Promise<void>;
  /** Packages of the business (owner only), optionally for one client number, newest first. */
  packages(businessId: string, phone?: string): Promise<ClientPackage[]>;
  /** Owner only: 1–50 sessions, an optional expiry not in the past, a note of at most 200 characters. */
  savePackage(businessId: string, input: PackageInput): Promise<string>;
  closePackage(id: string): Promise<void>;
  clientHistory(businessId: string, phone: string): Promise<BizBooking[]>;
  /** A venue client's hall bookings (0055), owner only, every status, latest first, as the owner sees them. */
  clientVenueHistory(businessId: string, phone: string): Promise<BizVenueBooking[]>;
  /** A number with a booking or a hall booking at the business (0055); 'not_found' otherwise. */
  setClientNote(businessId: string, phone: string, note: string): Promise<void>;

  myInvites(): Promise<StaffInvite[]>;
  answerInvite(staffId: string, accept: boolean): Promise<void>;
  leaveStaff(staffId: string): Promise<void>;
  setMyPhotoVisible(staffId: string, visible: boolean): Promise<void>;

  listPhotos(businessId: string): Promise<BizPhoto[]>;
  addPhoto(businessId: string, localUri: string): Promise<BizPhoto>; // 'too_many_photos' after 6
  deletePhoto(photoId: string): Promise<void>;
  /** Sets (from a local image) or removes the staff member's photo; whether customers see it is show_photo's job. */
  setStaffPhoto(staffId: string, localUri: string | null): Promise<void>;

  /**
   * A pet's health records for the clinic (its owner and active staff; 'forbidden' otherwise), newest first: every record
   * while it has a booking for the pet not cancelled before the visit, else only the records it added (0039).
   */
  clinicPetRecords(businessId: string, petId: string): Promise<PetRecord[]>;
  /**
   * Adds a record after a visit (a completed booking, or a confirmed one from its day on; 'no_visit'), or corrects one the
   * clinic added within 7 days ('too_late'; 'forbidden' for the owner's or another clinic's, 'not_found'). Resolves to its id.
   */
  saveClinicRecord(businessId: string, petId: string, input: PetRecordInput): Promise<string>;

  // Venues (0041). Config is written by the owner only ('forbidden' otherwise; 'invalid' for a business that is not a venue).
  /** The venue's whole configuration (owner and staff). */
  venueConfig(businessId: string): Promise<VenueConfig>;
  /** The venue's type (or none) and amenities, through the business's own row. */
  saveVenueDetails(businessId: string, details: { venueType: VenueType | null; amenities: Amenity[] }): Promise<void>;
  /** A section's capacity, 1–5000 guests. */
  saveVenueCapacity(sectionId: string, capacity: number): Promise<void>;
  /** Adds or edits a session (never deleted: made inactive); resolves to its id. 'name_required', 'too_long', 'too_many'. */
  saveVenueSession(businessId: string, input: VenueSessionInput): Promise<string>;
  /** A section's weekday and weekend price in a session; both null stops offering the section in it. */
  saveVenuePrices(sessionId: string, sectionId: string, weekday: number | null, weekend: number | null): Promise<void>;
  /** Adds or edits a dated price or closure; resolves to its id. 'overlap' with another of the same session and section scope. */
  saveVenueOverride(businessId: string, input: VenueOverrideInput): Promise<string>;
  deleteVenueOverride(id: string): Promise<void>;
  /** Adds or edits an add-on (never deleted: made inactive); resolves to its id. */
  saveVenueAddon(businessId: string, input: VenueAddonInput): Promise<string>;
  /** Publishes the terms as the next version (bookings keep the version they accepted); the same text returns the current id. */
  publishVenueTerms(businessId: string, body: string): Promise<string>;
  /** The venue's bookings overlapping [from, to) (at most 93 days), for the owner and active staff. */
  venueBookings(businessId: string, from: string, to: string, includeCancelled?: boolean): Promise<BizVenueBooking[]>;
  /** Completed or no-show after the start (owner or staff; correctable for 7 days); cancelled by the business (owner only). */
  setVenueBookingStatus(id: string, status: BizStatus): Promise<void>;

  // Site visits (0043): a venue's free visits, booked as ordinary slots and run as ordinary bookings.
  /** On or off, the length and who receives visitors; `supported` false where there is nothing to set (not a venue, before 0043). */
  siteVisits(businessId: string): Promise<SiteVisitSettings>;
  /**
   * The venue's owner switches visits on (30, 45 or 60 minutes: 'invalid'; at least one of its active staff: 'staff_required')
   * or off (the visits booked stay); 'forbidden' for anyone else, 'invalid' for a business that is not a venue.
   */
  setSiteVisits(businessId: string, input: SiteVisitInput): Promise<void>;
}
