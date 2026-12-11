import {
  pgError, toBizBooking, toBizClient, toBizRoom, toBizService, toBizStaff, toInvite, toMyBusiness, toOverride,
  toServiceRow, toSettings, toSettingsRow, toShiftRow, toTimeOff, wall,
} from './bizMappers';

test('wall times drop the seconds', () => {
  expect(wall('09:30:00')).toBe('09:30');
  expect(wall('23:05')).toBe('23:05');
});

test('Postgres errors become app codes; APP codes pass through', () => {
  expect(pgError({ code: '23514', message: 'new row violates check constraint' }).code).toBe('invalid');
  expect(pgError({ code: '22P02', message: 'invalid input syntax for type uuid' }).code).toBe('invalid');
  expect(pgError({ code: '22007', message: 'invalid input syntax for type time' }).code).toBe('invalid');
  expect(pgError({ code: '42501', message: 'new row violates row-level security policy' }).code).toBe('forbidden');
  expect(pgError({ code: 'P0001', message: 'APP:in_use' }).code).toBe('in_use');
  expect(pgError({ message: 'Network request failed' }).code).toBe('network');
  expect(pgError({ code: 'XX000', message: 'boom' }).code).toBe('unknown');
});

test('my_businesses rows', () => {
  expect(toMyBusiness({ business_id: 'b', name_ar: 'ص', name_en: 'S', status: 'pending', role: 'staff', staff_id: 's', status_note: '' }))
    .toEqual({ id: 'b', nameAr: 'ص', nameEn: 'S', status: 'pending', role: 'staff', staffId: 's', statusNote: '', categorySlug: null });
  expect(toMyBusiness({ business_id: 'b', name_ar: 'ص', name_en: 'S', status: 'rejected', role: 'owner', staff_id: null, status_note: 'ناقص' }).statusNote)
    .toBe('ناقص');
});

test('settings rows and patches', () => {
  const row = {
    id: 'b', name_ar: 'ص', name_en: '', description: 'd', district: 'x', address: 'a', phone: null, lat: 26.3, lng: 43.9,
    category_slug: 'barber', city_id: 'c', serves: 'both', cr_number: '1010123456', status: 'approved', hide_staff_photos: false,
    closes_for_prayer: true, prayer_minutes: 30, jumuah_minutes: 60, slot_interval_min: 15, min_notice_min: 30,
    max_days_ahead: 60, cancel_free_hours: 2, home_visits: true, home_radius_km: 15, home_fee: '20.00', home_travel_min: 25,
    group_bookings: false,
  } as const;
  expect(toSettings(row, [{ id: 's1', gender: 'male' }])).toEqual({
    id: 'b', nameAr: 'ص', nameEn: '', description: 'd', descriptionEn: '', district: 'x', districtEn: '', address: 'a', phone: null, lat: 26.3, lng: 43.9,
    categorySlug: 'barber', cityId: 'c', serves: 'both', crNumber: '1010123456', status: 'approved', hideStaffPhotos: false,
    closesForPrayer: true, prayerMinutes: 30, jumuahMinutes: 60, slotIntervalMin: 15, minNoticeMin: 30, maxDaysAhead: 60,
    cancelFreeHours: 2, homeVisits: true, homeRadiusKm: 15, homeFee: 20, homeTravelMin: 25, groupBookings: false, vetLicence: null,
    sections: [{ id: 's1', gender: 'male' }],
  });
  expect(toSettings({ ...row, group_bookings: true }, []).groupBookings).toBe(true);
  expect(toSettingsRow({ groupBookings: true })).toEqual({ group_bookings: true });
  expect(toSettingsRow({ prayerMinutes: 20, hideStaffPhotos: true, phone: '' }))
    .toEqual({ prayer_minutes: 20, hide_staff_photos: true, phone: null });
  expect(toSettingsRow({ homeVisits: true, homeRadiusKm: 12, homeFee: 30, homeTravelMin: 40 }))
    .toEqual({ home_visits: true, home_radius_km: 12, home_fee: 30, home_travel_min: 40 });
  expect(toSettingsRow({})).toEqual({});
});

test('service rows: numeric price as text, staff from the join', () => {
  const s = toBizService({
    id: 'v', section_id: 's', name_ar: 'قص', name_en: 'Cut', duration_min: 30, buffer_min: 5, price: '45.50',
    same_gender_staff: false, through_prayer: true, needs_room: false, active: true, home_visit: true,
    staff_services: [{ staff_id: 'a' }, { staff_id: 'b' }],
  });
  expect(s).toEqual({ id: 'v', sectionId: 's', nameAr: 'قص', nameEn: 'Cut', durationMin: 30, bufferMin: 5, price: 45.5,
    sameGenderStaff: false, throughPrayer: true, needsRoom: false, active: true, homeVisit: true, staffIds: ['a', 'b'], sizePrices: null });
  // Size prices are written as given (null clears them; the live backend sends null for pet clinics only).
  expect(toServiceRow({ ...s, nameAr: ' قص ' })).toEqual({ name_ar: 'قص', name_en: 'Cut', duration_min: 30, buffer_min: 5,
    price: 45.5, same_gender_staff: false, through_prayer: true, needs_room: false, home_visit: true, size_prices: null });
  // Without the switch (an older caller), the column is left as it is.
  const { homeVisit: _h, ...older } = s;
  expect(toServiceRow(older)).not.toHaveProperty('home_visit');
});

test('staff rows say whether an account is linked, never which', () => {
  const m = toBizStaff({ id: 'm', section_id: 's', name: 'خالد', title: '', phone: '+966500000001', gender: 'male', show_photo: false,
    photo_path: null, active: true, profile_id: 'user-1', staff_services: [{ service_id: 'v' }] });
  expect(m).toEqual({ id: 'm', sectionId: 's', name: 'خالد', title: '', titleEn: '', phone: '+966500000001', gender: 'male', showPhoto: false,
    photoPath: null, active: true, linked: true, serviceIds: ['v'] });
  expect(Object.values(m)).not.toContain('user-1');
});

test('rooms, shifts, overrides and time off', () => {
  expect(toBizRoom({ id: 'r', section_id: 's', name: 'R1', active: false })).toEqual({ id: 'r', sectionId: 's', name: 'R1', active: false });
  expect(toShiftRow({ staff_id: 'm', schedule: 'ramadan', weekday: 5, start_time: '20:00:00', end_time: '02:00:00' }))
    .toEqual({ staffId: 'm', schedule: 'ramadan', weekday: 5, start: '20:00', end: '02:00' });
  expect(toOverride({ id: 'o', staff_id: 'm', day: '2026-12-01', start_time: '10:00:00', end_time: '14:00:00' }))
    .toEqual({ id: 'o', staffId: 'm', day: '2026-12-01', start: '10:00', end: '14:00' });
  expect(toTimeOff({ id: 't', staff_id: null, starts_at: '2026-12-01T21:00:00+00:00', ends_at: '2026-12-02T21:00:00+00:00', reason: 'Eid' }))
    .toEqual({ id: 't', staffId: null, startsAt: '2026-12-01T21:00:00.000Z', endsAt: '2026-12-02T21:00:00.000Z', reason: 'Eid' });
});

describe('calendar rows', () => {
  const row = {
    id: 'k', service_id: 'v', service_name_ar: 'قص', service_name_en: 'Cut', staff_id: 'm', staff_name: 'خالد', room_id: null,
    starts_at: '2026-11-22T07:00:00+00:00', ends_at: '2026-11-22T07:30:00+00:00', busy_until: '2026-11-22T07:40:00+00:00',
    status: 'confirmed', source: 'walk_in', person_first_name: 'Omar', person_name: null, person_phone: null, person_gender: 'male',
    notes: null, price: '40.00', late_cancel: false, conflict: true,
    busy_from: '2026-11-22T07:00:00+00:00', at_home: false, travel_fee: '0.00', home_address: null, home_lat: null, home_lng: null,
  };
  test('a visit at the business', () => {
    expect(toBizBooking(row)).toEqual({
      id: 'k', serviceId: 'v', serviceNameAr: 'قص', serviceNameEn: 'Cut', staffId: 'm', staffName: 'خالد', roomId: null,
      start: '2026-11-22T07:00:00.000Z', end: '2026-11-22T07:30:00.000Z', busyUntil: '2026-11-22T07:40:00.000Z',
      status: 'confirmed', source: 'walk_in', personFirstName: 'Omar', personName: null, personPhone: null, personGender: 'male',
      notes: null, price: 40, lateCancel: false, conflict: true,
      atHome: false, travelFee: 0, homeAddress: null, homeLat: null, homeLng: null, groupId: null, groupSize: null,
      busyFrom: '2026-11-22T07:00:00.000Z', petId: null, pet: null, siteVisit: false,
    });
  });
  test('a home visit is busy from when the staff member leaves; a row without busy_from is busy from its start', () => {
    expect(toBizBooking({ ...row, at_home: true, busy_from: '2026-11-22T06:30:00+00:00' }).busyFrom).toBe('2026-11-22T06:30:00.000Z');
    const { busy_from: _b, ...older } = row;
    expect(toBizBooking(older).busyFrom).toBe('2026-11-22T07:00:00.000Z');
  });
  test('a person of a group: the group and how many people it has', () => {
    expect(toBizBooking({ ...row, source: 'app', group_id: 'g1', group_size: 3 })).toMatchObject({ groupId: 'g1', groupSize: 3 });
    expect(toBizBooking({ ...row, group_id: null, group_size: null })).toMatchObject({ groupId: null, groupSize: null });
  });
  test('a home visit: the fee, and the address and location when the caller may see them', () => {
    expect(toBizBooking({ ...row, source: 'app', at_home: true, travel_fee: '25.00', home_address: 'حي الريان', home_lat: 26.31, home_lng: 43.97 }))
      .toMatchObject({ atHome: true, travelFee: 25, homeAddress: 'حي الريان', homeLat: 26.31, homeLng: 43.97 });
    expect(toBizBooking({ ...row, source: 'app', at_home: true, travel_fee: 25 }))
      .toMatchObject({ atHome: true, travelFee: 25, homeAddress: null, homeLat: null, homeLng: null });
  });
});

test('client and invite rows', () => {
  expect(toBizClient({ phone: '+966512345678', name: 'Ali', visits: 3, no_shows: 1, upcoming: 0, last_visit: '2026-11-01T10:00:00+00:00', note: '' }))
    .toEqual({ phone: '+966512345678', name: 'Ali', visits: 3, noShows: 1, upcoming: 0, lastVisit: '2026-11-01T10:00:00.000Z', note: '', visitor: false });
  expect(toBizClient({ phone: 'p', name: 'n', visits: 0, no_shows: 0, upcoming: 1, last_visit: null, note: 'x' }).lastVisit).toBeNull();
  expect(toInvite({ staff_id: 's', business_id: 'b', business_name_ar: 'ص', business_name_en: '', staff_name: 'خالد' }))
    .toEqual({ staffId: 's', businessId: 'b', businessNameAr: 'ص', businessNameEn: '', staffName: 'خالد' });
});

// Plan 32 (0054): business_clients says who only came for site visits. A live read before 0054 has no such column.
test('a client row says whether they are a site visitor; a row without it is not one', () => {
  const row = { phone: 'p', name: 'n', visits: 1, no_shows: 0, upcoming: 0, last_visit: '2026-11-01T10:00:00+00:00', note: '' };
  expect(toBizClient({ ...row, visitor: true }).visitor).toBe(true);
  expect(toBizClient({ ...row, visitor: false }).visitor).toBe(false);
  expect(toBizClient({ ...row, visitor: null }).visitor).toBe(false);
  expect(toBizClient(row).visitor).toBe(false);
});
