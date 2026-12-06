import { districtKey } from '@/lib/district';

import { createDemoBackend } from './demoBackend';
import { SEED } from './seed';

const NOW = new Date('2026-06-01T08:00:00Z');
const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
};
const fresh = () => createDemoBackend({ now: () => NOW, storage: memoryStorage() });
const names = async (p: ReturnType<ReturnType<typeof fresh>['searchBusinesses']>) => (await p).map((b) => b.id);

describe('demo search filters', () => {
  test('searchDistricts lists one label per district key', async () => {
    const list = await fresh().searchDistricts(SEED.ids.buraydah);
    expect(list.map((d) => d.district)).toEqual(expect.arrayContaining(['حي الصفراء', 'حي الخليج']));
    const keys = list.map((d) => districtKey(d.district));
    expect(new Set(keys).size).toBe(keys.length);
  });

  test('searchDistricts and searchBusinesses carry the English district (0063)', async () => {
    const list = await fresh().searchDistricts(SEED.ids.buraydah);
    expect(list).toEqual(expect.arrayContaining([{ district: 'حي الصفراء', districtEn: 'Al Safra' }]));
    const [b] = await fresh().searchBusinesses({ district: 'حي الصفراء' });
    expect(b.districtEn).toBe('Al Safra');
    expect((await fresh().searchBusinesses({ district: 'Al Safra' }))).toEqual([]); // matched by the Arabic key only
  });

  test('district matches whatever the spelling', async () => {
    expect(await names(fresh().searchBusinesses({ district: 'الصفراء' }))).toEqual([SEED.ids.barber]);
    expect(await names(fresh().searchBusinesses({ district: 'حى الصفراء' }))).toEqual([SEED.ids.barber]);
  });

  test('a blank district is no filter', async () => {
    const b = fresh();
    expect(await names(b.searchBusinesses({ district: '  ' }))).toEqual(await names(b.searchBusinesses({})));
  });

  test('home visit keeps businesses with a home-visit service, priced by it', async () => {
    const found = await fresh().searchBusinesses({ homeVisit: true });
    expect(found.map((b) => b.id).sort()).toEqual([SEED.ids.barber, SEED.ids.events].sort());
    expect(found.find((b) => b.id === SEED.ids.barber)?.minPrice).toBe(60);
  });

  test('home visit with a max price counts home-visit prices only', async () => {
    const b = fresh();
    expect(await names(b.searchBusinesses({ homeVisit: true, maxPrice: 50 }))).toEqual([]);
    expect(await names(b.searchBusinesses({ homeVisit: true, maxPrice: 60 }))).toEqual([SEED.ids.barber]);
  });

  test('minRating keeps businesses averaging at least that', async () => {
    const b = fresh();
    const all = await b.searchBusinesses({ limit: 50 });
    const sums = await b.reviewSummaries(all.map((x) => x.id));
    const expected = all.filter((x) => (sums[x.id]?.average ?? 0) >= 4.5).map((x) => x.id);
    expect(expected.length).toBeGreaterThan(0);
    expect(await names(b.searchBusinesses({ minRating: 4.5, limit: 50 }))).toEqual(expected);
  });

  test('a minimum rating outside 1-5 is invalid', async () => {
    await expect(fresh().searchBusinesses({ minRating: 6 })).rejects.toMatchObject({ code: 'invalid' });
    await expect(fresh().searchBusinesses({ minRating: 0.5 })).rejects.toMatchObject({ code: 'invalid' });
  });
});
