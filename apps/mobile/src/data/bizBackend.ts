import type { OwnerReview, PetRecord, PetRecordInput } from './types';
import type {
  BizBooking, BizClient, BizRoom, BizService, BizSettings, BizStaff, BizStatus, BookingsOptions, MyBusiness, NewBusiness, RoomInput, Schedule, ServiceInput, SettingsPatch, ShiftOverride, ShiftRow, ShiftTimes, StaffInput, StaffInvite, TimeOff, WalkInInput, BizPhoto, ClientPackage, PackageInput,
} from './bizTypes';

/** Business mode's data. Every method rejects with AppError only. Times are ISO strings, days YYYY-MM-DD. */
export interface BusinessBackend {
  myBusinesses(): Promise<MyBusiness[]>;
  registerBusiness(input: NewBusiness): Promise<string>;
  getSettings(businessId: string): Promise<BizSettings>;
  updateSettings(businessId: string, patch: SettingsPatch): Promise<BizSettings>;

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
}
