import { distanceKm } from '@/lib/geo';
import { emptyDraft, type Draft } from '@/state/draft';

import { firstIncomplete, homeErrors, outOfArea } from './rules';

const SHOP = { lat: 26.326, lng: 43.975, homeRadiusKm: 10 };
const NEAR = { lat: 26.335, lng: 43.98 }; // about 1 km away
const RIYADH = { lat: 24.71, lng: 46.67 };

test('exactly on the radius is inside, as on the server; a step beyond is outside (Review Focus 3)', () => {
  const edge = { lat: 26.42, lng: 43.975 };
  const d = distanceKm(SHOP.lat, SHOP.lng, edge.lat, edge.lng);
  expect(outOfArea({ ...SHOP, homeRadiusKm: d }, edge.lat, edge.lng)).toBe(false);
  expect(outOfArea({ ...SHOP, homeRadiusKm: d - 0.001 }, edge.lat, edge.lng)).toBe(true);
  expect(outOfArea(SHOP, NEAR.lat, NEAR.lng)).toBe(false);
  expect(outOfArea(SHOP, RIYADH.lat, RIYADH.lng)).toBe(true);
  // without the business's location nothing can be measured (the server refuses that case itself)
  expect(outOfArea({ ...SHOP, lat: null }, RIYADH.lat, RIYADH.lng)).toBe(false);
});

const home = (h: Partial<Draft['home']>): Draft['home'] => ({ lat: null, lng: null, address: 'حي الريان', ...h });

test('a location outside the area is a place problem as soon as it is known', () => {
  expect(homeErrors(home({}), SHOP)).toEqual({ location: true });
  expect(homeErrors(home(NEAR), SHOP)).toEqual({});
  expect(homeErrors(home(RIYADH), SHOP)).toEqual({ area: 'out_of_area' });
  expect(homeErrors(home({ ...RIYADH, address: '' }), SHOP)).toEqual({ area: 'out_of_area', address: 'address_required' });
});

test('a returning customer whose location is outside the area resumes at "where"', () => {
  const d: Draft = { ...emptyDraft(), where: 'home', home: home(RIYADH), day: '2026-11-22',
    slot: { start: '2026-11-22T07:00:00.000Z', end: '2026-11-22T08:00:00.000Z', staffIds: ['s'] } };
  expect(firstIncomplete(d, true, SHOP)).toBe('where');
  expect(firstIncomplete({ ...d, home: home(NEAR) }, true, SHOP)).toBe('confirm');
});
