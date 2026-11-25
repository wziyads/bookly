import { createSupabaseAdminBackend, toAdminBusiness, toAdminReview } from './admin';
import type { Client } from './client';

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

test('an admin review row names its service, and reads as empty before 0049', () => {
  const row = { review_id: 'r', business_id: 'b', business_name_ar: 'م', business_name_en: '', rating: 4, body: '', author: 'س',
    created_at: '2026-11-20T10:00:00+00:00', reply: null, hidden: false };
  expect(toAdminReview({ ...row, service_name_ar: 'قص', service_name_en: 'Cut' })).toMatchObject({ serviceNameAr: 'قص', serviceNameEn: 'Cut' });
  expect(toAdminReview({ ...row, service_name_ar: null })).toMatchObject({ serviceNameAr: '', serviceNameEn: '' });
  expect(toAdminReview(row)).toMatchObject({ serviceNameAr: '', serviceNameEn: '' });
});

test('status_changed_at is mapped, and a row without it reads as null', () => {
  expect(toAdminBusiness({ ...ROW, status_changed_at: '2026-11-24T08:00:00+00:00' }).statusChangedAt).toBe('2026-11-24T08:00:00.000Z');
  expect(toAdminBusiness({ ...ROW, status_changed_at: null }).statusChangedAt).toBeNull();
  expect(toAdminBusiness(ROW).statusChangedAt).toBeNull();
});

test('the status call sends the details shown only when given (Plan 28: an old build sends none)', async () => {
  const rpc = jest.fn(async () => ({ data: null, error: null }));
  const admin = createSupabaseAdminBackend({ rpc } as unknown as Client, async () => 'u');
  await admin.setBusinessStatus('b', 'approved', undefined, { nameAr: 'قاعة', crNumber: '1010000000', vetLicence: '' });
  expect(rpc).toHaveBeenLastCalledWith('admin_set_business_status',
    { p_business_id: 'b', p_status: 'approved', p_note: '', p_name_ar: 'قاعة', p_cr_number: '1010000000', p_vet_licence: '' });
  await admin.setBusinessStatus('b', 'rejected', 'ناقص');
  expect(rpc).toHaveBeenLastCalledWith('admin_set_business_status', { p_business_id: 'b', p_status: 'rejected', p_note: 'ناقص' });
});
