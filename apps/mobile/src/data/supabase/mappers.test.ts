import {
  authError, toBusinessDetail, toBusinessSummary, toMyBooking, toProfile, toProfileRow, toSlot,
} from './mappers';

const BIZ = '00000000-0000-4000-8000-b00000000001';
const SEC = '00000000-0000-4000-8000-a00000000001';
const SVC = '00000000-0000-4000-8000-d00000000001';
const STF = '00000000-0000-4000-8000-e00000000001';

describe('toBusinessSummary', () => {
  test('maps a search_businesses row, numeric string to number', () => {
    expect(toBusinessSummary({
      business_id: BIZ, name_ar: 'ص', name_en: 'S', category_slug: 'barber', city_id: 'c1', district: 'د',
      serves: 'men', min_price: '30.00', has_female_staff: false, cover_path: 'business/b/1.jpg',
    })).toEqual({
      id: BIZ, nameAr: 'ص', nameEn: 'S', categorySlug: 'barber', cityId: 'c1', district: 'د', districtEn: '',
      serves: 'men', minPrice: 30, hasFemaleStaff: false, coverPath: 'business/b/1.jpg',
    });
  });
  test('keeps a null min_price as null', () => {
    expect(toBusinessSummary({
      business_id: BIZ, name_ar: 'ص', name_en: '', category_slug: 'spa', city_id: 'c1', district: '',
      serves: 'both', min_price: null, has_female_staff: true, cover_path: null,
    }).minPrice).toBeNull();
  });
});

describe('toBusinessDetail', () => {
  const parts = {
    business: {
      id: BIZ, name_ar: 'ص', name_en: 'S', category_slug: 'barber', city_id: 'c1', district: 'د', serves: 'men' as const,
      description: 'وصف', address: 'عنوان', phone: '+966551110001', lat: 26.3, lng: 43.9,
      closes_for_prayer: true, prayer_minutes: 30, max_days_ahead: 60, cancel_free_hours: 2,
      home_visits: true, home_radius_km: 15, home_fee: '25.00', group_bookings: false,
    },
    sections: [{ id: SEC, gender: 'male' as const }],
    services: [{ id: SVC, section_id: SEC, name_ar: 'قص', name_en: 'Cut', duration_min: 30, price: '45.50', same_gender_staff: false, home_visit: true }],
    staff: [{ id: STF, section_id: SEC, name: 'خالد', title: 'حلاق', gender: 'male' as const, photo_path: null }],
    staffServices: [{ staff_id: STF, service_id: SVC }],
    shifts: [
      { staff_id: STF, weekday: 0, start_time: '09:00:00', end_time: '23:00:00', schedule: 'regular' as const },
      { staff_id: 'other', weekday: 0, start_time: '09:00:00', end_time: '23:00:00', schedule: 'regular' as const },
    ],
  };
  test('maps all parts, takes service gender from its section, dedupes shifts', () => {
    expect(toBusinessDetail(parts)).toEqual({
      id: BIZ, nameAr: 'ص', nameEn: 'S', categorySlug: 'barber', cityId: 'c1', district: 'د', districtEn: '', serves: 'men',
      minPrice: 45.5, hasFemaleStaff: false, description: 'وصف', descriptionEn: '', address: 'عنوان', phone: '+966551110001',
      lat: 26.3, lng: 43.9, closesForPrayer: true, prayerMinutes: 30, maxDaysAhead: 60, cancelFreeHours: 2,
      homeVisits: true, homeRadiusKm: 15, homeFee: 25, groupBookings: false,
      services: [{ id: SVC, sectionId: SEC, gender: 'male', nameAr: 'قص', nameEn: 'Cut', durationMin: 30, price: 45.5, sameGenderStaff: false, homeVisit: true }],
      staff: [{ id: STF, sectionId: SEC, name: 'خالد', title: 'حلاق', titleEn: '', gender: 'male', sectionGender: 'male', photoPath: null, serviceIds: [SVC] }],
      shifts: [{ weekday: 0, start: '09:00', end: '23:00', schedule: 'regular' }],
      photos: [],
      coverPath: null,
    });
  });
  test('business photos come in their saved order', () => {
    const r = toBusinessDetail({ ...parts, photos: [{ path: 'business/b/2.jpg', sort_order: 1 }, { path: 'business/b/1.jpg', sort_order: 0 }] });
    expect(r.photos).toEqual(['business/b/1.jpg', 'business/b/2.jpg']);
  });
  test('staff carry the gender of their section even when their own differs', () => {
    const r = toBusinessDetail({
      ...parts,
      sections: [{ id: SEC, gender: 'female' as const }],
      staff: [{ ...parts.staff[0], gender: 'male' as const }],
    });
    expect(r.staff[0]).toMatchObject({ gender: 'male', sectionGender: 'female' });
  });
  test('services and staff whose section is missing are dropped', () => {
    const r = toBusinessDetail({
      ...parts,
      services: [...parts.services, { ...parts.services[0], id: 'orphan', section_id: 'nope' }],
      staff: [...parts.staff, { ...parts.staff[0], id: 'orphan-staff', section_id: 'nope' }],
      shifts: [...parts.shifts, { staff_id: 'orphan-staff', weekday: 1, start_time: '10:00:00', end_time: '12:00:00', schedule: 'regular' as const }],
    });
    expect(r.services.map((s) => s.id)).toEqual([SVC]);
    expect(r.staff.map((s) => s.id)).toEqual([STF]);
    expect(r.shifts).toHaveLength(1);
  });
  test('the home-visit radius, with the database default when the row has none', () => {
    expect(toBusinessDetail(parts).homeRadiusKm).toBe(15);
    const { home_radius_km: _r, ...older } = parts.business;
    expect(toBusinessDetail({ ...parts, business: older as typeof parts.business }).homeRadiusKm).toBe(10);
  });
  test('a business without home visits and a service not offered at home', () => {
    const r = toBusinessDetail({ ...parts, business: { ...parts.business, home_visits: false, home_fee: 0 }, services: [{ ...parts.services[0], home_visit: false }] });
    expect(r).toMatchObject({ homeVisits: false, homeFee: 0 });
    expect(r.services[0].homeVisit).toBe(false);
  });
  test('group bookings: as the row says', () => {
    expect(toBusinessDetail({ ...parts, business: { ...parts.business, group_bookings: true } }).groupBookings).toBe(true);
    expect(toBusinessDetail(parts).groupBookings).toBe(false);
  });
  test('no services gives null minPrice', () => {
    expect(toBusinessDetail({ ...parts, services: [], staffServices: [] }).minPrice).toBeNull();
  });
});

test('toSlot', () => {
  expect(toSlot({ slot_start: '2026-11-22T09:00:00+00:00', slot_end: '2026-11-22T09:30:00+00:00', staff_ids: [STF] }))
    .toEqual({ start: '2026-11-22T09:00:00.000Z', end: '2026-11-22T09:30:00.000Z', staffIds: [STF] });
});

describe('toMyBooking', () => {
  const row = {
    id: 'k1', business_id: BIZ, business_name_ar: 'ص', business_name_en: 'S', business_phone: null, district: 'د',
    cancel_free_hours: 2, service_name_ar: 'قص', service_name_en: 'Cut', staff_name: 'خالد',
    starts_at: '2026-11-22T09:00:00+00:00', ends_at: '2026-11-22T09:30:00+00:00', price: '45.00',
    status: 'confirmed' as const, for_self: true, person_name: 'سارة', late_cancel: false, notes: '',
    at_home: false, travel_fee: '0.00', home_address: null, home_lat: null, home_lng: null,
  };
  test('a visit at the business', () => {
    expect(toMyBooking(row)).toEqual({
      id: 'k1', businessId: BIZ, businessNameAr: 'ص', businessNameEn: 'S', businessPhone: null, district: 'د', districtEn: '',
      cancelFreeHours: 2, serviceNameAr: 'قص', serviceNameEn: 'Cut', staffName: 'خالد',
      start: '2026-11-22T09:00:00.000Z', end: '2026-11-22T09:30:00.000Z', price: 45, status: 'confirmed',
      forSelf: true, personName: 'سارة', lateCancel: false, notes: '', atHome: false, travelFee: 0, homeAddress: null,
      groupId: null, groupSize: null, groupArrangement: null, busyFrom: '2026-11-22T09:00:00.000Z', petId: null, siteVisit: false, categorySlug: null,
    });
  });
  test('a person of a group carries the group, its size and arrangement; a single booking has nulls', () => {
    expect(toMyBooking({ ...row, group_id: 'g1', group_size: 3, group_arrangement: 'sequence' }))
      .toMatchObject({ groupId: 'g1', groupSize: 3, groupArrangement: 'sequence' });
    expect(toMyBooking({ ...row, group_id: null, group_size: null, group_arrangement: null }))
      .toMatchObject({ groupId: null, groupSize: null, groupArrangement: null });
    expect(toMyBooking({ ...row, group_id: 'g1', group_size: 2, group_arrangement: 'together' }).groupArrangement).toBe('together');
  });
  test('a home visit carries the travel fee and the address', () => {
    expect(toMyBooking({ ...row, at_home: true, travel_fee: '25.50', home_address: 'حي الريان، شارع ٥', home_lat: 26.3, home_lng: 43.9 }))
      .toMatchObject({ atHome: true, travelFee: 25.5, homeAddress: 'حي الريان، شارع ٥' });
  });
  test('busy_from (0036) is when the staff member leaves; before 0036 it is absent and the start stands in', () => {
    expect(toMyBooking({ ...row, at_home: true, busy_from: '2026-11-22T08:30:00+00:00' }).busyFrom).toBe('2026-11-22T08:30:00.000Z');
    expect(toMyBooking({ ...row, at_home: true }).busyFrom).toBe('2026-11-22T09:00:00.000Z');
    expect(toMyBooking({ ...row, busy_from: null }).busyFrom).toBe('2026-11-22T09:00:00.000Z');
  });
});

describe('profile mappers', () => {
  test('toProfile', () => {
    expect(toProfile({
      id: 'u1', full_name: 'سارة', phone: '+966500000101', gender: 'female', locale: 'en', hijri_first: false,
      consented_at: '2026-11-21T10:00:00+00:00', is_admin: true,
    })).toEqual({
      id: 'u1', fullName: 'سارة', phone: '+966500000101', gender: 'female', locale: 'en', hijriFirst: false,
      consentedAt: '2026-11-21T10:00:00.000Z', isAdmin: true,
    });
  });
  test('toProfile falls back to ar for an unknown locale and keeps nulls', () => {
    expect(toProfile({ id: 'u1', full_name: '', phone: null, gender: null, locale: 'xx', hijri_first: true, consented_at: null }))
      .toMatchObject({ locale: 'ar', phone: null, gender: null, consentedAt: null });
  });
  test('toProfileRow maps only the given fields and never phone', () => {
    expect(toProfileRow({ fullName: 'A', gender: 'male', locale: 'ar', hijriFirst: true, consentedAt: '2026-11-21T10:00:00.000Z' }))
      .toEqual({ full_name: 'A', gender: 'male', locale: 'ar', hijri_first: true, consented_at: '2026-11-21T10:00:00.000Z' });
    expect(toProfileRow({ gender: 'female' })).toEqual({ gender: 'female' });
  });
});

describe('authError', () => {
  test('429 is rate_limited', () => expect(authError({ status: 429 }).code).toBe('rate_limited'));
  test('expired or invalid code is bad_code', () => {
    expect(authError({ message: 'Token has expired or is invalid' }).code).toBe('bad_code');
    expect(authError({ code: 'otp_expired' }).code).toBe('bad_code');
  });
  test('a failed fetch is network, anything else unknown', () => {
    expect(authError(new TypeError('Network request failed')).code).toBe('network');
    expect(authError({ message: 'boom' }).code).toBe('unknown');
  });
});

describe('authError network cases', () => {
  test('status 0 and retryable fetch errors are network', () => {
    expect(authError({ status: 0, message: 'x' }).code).toBe('network');
    expect(authError({ name: 'AuthRetryableFetchError', message: 'x' }).code).toBe('network');
  });
});
