import type { Client } from './client';
import { toBizStaff, staffCols } from './bizMappers';
import { toBusinessDetail } from './mappers';
import { createSupabaseBackend } from './supabaseBackend';
import { STAFF_TITLE_EN_LIVE } from './staffTitleEn';

// Plan 59 (0071): a team member's job title in English, behind a gate until the migration is live.

const BUSINESS_ROW = {
  id: 'b', name_ar: 'ص', name_en: '', category_slug: 'barber', city_id: 'c', district: 'حي الصفراء', serves: 'men', description: 'وصف',
  address: '', phone: null, lat: null, lng: null, closes_for_prayer: true, prayer_minutes: 30, max_days_ahead: 60,
  cancel_free_hours: 2, home_visits: false, home_fee: 0, home_radius_km: 10, group_bookings: false,
};
const STAFF_ROW = {
  id: 'm1', section_id: 's1', name: 'خالد', title: 'حلاق أول', phone: null, gender: 'male', show_photo: false, photo_path: null,
  active: true, profile_id: null, staff_services: [],
};

/** A stand-in client that records every select (table and columns) and every write on `staff`. */
function fake(staffExtra: Record<string, unknown> = {}) {
  const selects: { table: string; cols: string }[] = [];
  const writes: { op: string; values: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    let writing = false;
    const chain: Record<string, unknown> = {};
    const reply = () => {
      if (writing) return { data: [{ id: 'm1' }], error: null };
      if (table === 'staff' || table === 'staff_public') return { data: [{ ...STAFF_ROW, ...staffExtra }], error: null };
      if (table === 'businesses') return { data: BUSINESS_ROW, error: null };
      if (table === 'sections') return { data: [{ id: 's1', gender: 'male' }], error: null };
      return { data: [], error: null };
    };
    Object.assign(chain, {
      select: (c: string) => { selects.push({ table, cols: c }); return chain; },
      update: (v: Record<string, unknown>) => { writing = true; if (table === 'staff') writes.push({ op: 'update', values: v }); return chain; },
      insert: (v: Record<string, unknown>) => { writing = true; if (table === 'staff') writes.push({ op: 'insert', values: v }); return chain; },
      eq: () => chain, in: () => chain, order: () => chain,
      maybeSingle: () => Promise.resolve(reply()),
      single: () => Promise.resolve({ data: { id: 'm1', gender: 'male', category_slug: 'barber' }, error: null }),
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(reply()).then(ok, bad),
    });
    return chain;
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    rpc: jest.fn(async () => ({ data: null, error: null })), from,
  } as unknown as Client;
  return { client, selects, writes };
}
const cols = (s: string) => s.split(',').map((x) => x.trim());
const staffSelects = (f: ReturnType<typeof fake>) => f.selects.filter((s) => s.table === 'staff' || s.table === 'staff_public');
const save = { sectionId: 's1', name: 'خالد', title: 'حلاق أول', titleEn: 'Senior barber', phone: null, showPhoto: false, serviceIds: [] };

test('the gate is open: 0071 is live (2026-12-11); capabilities follow the constant, or the option when given', () => {
  expect(STAFF_TITLE_EN_LIVE).toBe(true);
  expect(createSupabaseBackend('http://x', 'k', fake().client).capabilities.staffTitleEn).toBe(STAFF_TITLE_EN_LIVE);
  expect(createSupabaseBackend('http://x', 'k', fake().client, { staffTitleEn: true }).capabilities.staffTitleEn).toBe(true);
  expect(createSupabaseBackend('http://x', 'k', fake().client, { staffTitleEn: false }).capabilities.staffTitleEn).toBe(false);
});

describe('with the gate closed (a database without 0071)', () => {
  const closed = { staffTitleEn: false };
  test('the business page and the owner list never select title_en, and read as an empty English title', async () => {
    const f = fake();
    const b = createSupabaseBackend('http://x', 'k', f.client, closed);
    const detail = await b.getBusiness('b');
    const list = await b.biz.listStaff('b');
    expect(staffSelects(f).length).toBeGreaterThanOrEqual(2);
    for (const s of staffSelects(f)) expect(s.cols).not.toMatch(/title_en/);
    expect(detail.staff[0]).toMatchObject({ title: 'حلاق أول', titleEn: '' });
    expect(list[0]).toMatchObject({ title: 'حلاق أول', titleEn: '' });
  });
  test('saving a team member never sends title_en, even if the input has it', async () => {
    const f = fake();
    const b = createSupabaseBackend('http://x', 'k', f.client, closed);
    await b.biz.saveStaff('b', { ...save, id: 'm1' });
    await b.biz.saveStaff('b', save);
    expect(f.writes).toHaveLength(2);
    for (const w of f.writes) {
      expect(w.values).not.toHaveProperty('title_en');
      expect(w.values).toMatchObject({ title: 'حلاق أول' });
    }
  });
});

describe('with the gate open (0071 live)', () => {
  const open = (extra = {}) => {
    const f = fake(extra);
    return { f, b: createSupabaseBackend('http://x', 'k', f.client, { staffTitleEn: true }) };
  };
  test('the page and the owner list select title_en and map it', async () => {
    const { f, b } = open({ title_en: 'Senior barber' });
    const detail = await b.getBusiness('b');
    const list = await b.biz.listStaff('b');
    expect(staffSelects(f).length).toBeGreaterThanOrEqual(2);
    for (const s of staffSelects(f)) expect(cols(s.cols)).toContain('title_en');
    expect(detail.staff[0]).toMatchObject({ title: 'حلاق أول', titleEn: 'Senior barber' });
    expect(list[0]).toMatchObject({ titleEn: 'Senior barber' });
  });
  test('saving sends the trimmed title_en, and leaves it out when the input has none', async () => {
    const { f, b } = open();
    await b.biz.saveStaff('b', { ...save, id: 'm1', titleEn: ' Senior barber ' });
    const { titleEn: _omit, ...without } = save;
    await b.biz.saveStaff('b', { ...without, id: 'm1' });
    expect(f.writes[0].values).toMatchObject({ title: 'حلاق أول', title_en: 'Senior barber' });
    expect(f.writes[1].values).not.toHaveProperty('title_en');
  });
});

describe('row mappers accept rows with or without title_en', () => {
  test('staffCols adds it only for a database that has it', () => {
    expect(staffCols(false)).not.toMatch(/title_en/);
    expect(cols(staffCols(true))).toEqual(expect.arrayContaining(['title', 'title_en']));
  });
  test('owner rows', () => {
    expect(toBizStaff(STAFF_ROW).titleEn).toBe('');
    expect(toBizStaff({ ...STAFF_ROW, title_en: 'Barber' }).titleEn).toBe('Barber');
    expect(toBizStaff({ ...STAFF_ROW, title_en: null }).titleEn).toBe('');
  });
  test('business detail', () => {
    const member = { id: 'm1', section_id: 's1', name: 'خالد', title: 'حلاق', gender: 'male' as const, photo_path: null };
    const parts = { business: { ...BUSINESS_ROW, serves: 'men' as const, home_fee: 0 }, sections: [{ id: 's1', gender: 'male' as const }], services: [], staff: [member], staffServices: [], shifts: [] };
    expect(toBusinessDetail(parts).staff[0].titleEn).toBe('');
    expect(toBusinessDetail({ ...parts, staff: [{ ...member, title_en: 'Barber' }] }).staff[0].titleEn).toBe('Barber');
    expect(toBusinessDetail({ ...parts, staff: [{ ...member, title_en: null }] }).staff[0].titleEn).toBe('');
  });
});
