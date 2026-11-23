import { toAdminBusiness } from './admin';

// Plan 17: admin_businesses ends with venue_type (0041); a project without it reads as none.
const ROW = {
  business_id: 'b', name_ar: 'قاعة', name_en: '', category_slug: 'venue', city_id: 'c', district: '', serves: 'both', status: 'approved',
  status_note: '', cr_number: '1010000000', phone: null, owner_name: 'x', owner_phone: null, services: 0, staff: 0, photos: 0, upcoming: 2,
  created_at: '2026-11-01T00:00:00+00:00', vet_licence: null,
};

test('the venue type is mapped, and missing before 0041', () => {
  expect(toAdminBusiness({ ...ROW, venue_type: 'istiraha' }).venueType).toBe('istiraha');
  expect(toAdminBusiness(ROW).venueType).toBeNull();
});
