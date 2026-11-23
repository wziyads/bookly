import { act, renderHook } from '@testing-library/react-native';

import {
  clearAllDrafts, clearDraft, clearGroupDraft, emptyDraft, getDraft, getGroupDraft, resetDraftsForTests, setDraft, setGroupDraft, useDraft,
} from './draft';

const SLOT = { start: '2026-11-22T06:30:00.000Z', end: '2026-11-22T07:00:00.000Z', staffIds: ['s1'] };

test('a new service starts from the empty draft', () => {
  expect(getDraft('svc')).toEqual({
    staffId: 'any', day: null, slot: null, who: 'me', guest: { name: '', gender: null, phone: '' }, notes: '',
    where: 'shop', home: { lat: null, lng: null, address: '' }, petId: null,
  });
  expect(emptyDraft()).toEqual(getDraft('svc'));
});

test('two mounts see the same draft and updates merge', async () => {
  const a = await renderHook(() => useDraft('svc'));
  const b = await renderHook(() => useDraft('svc'));
  await act(async () => { a.result.current[1]({ day: '2026-11-22' }); });
  await act(async () => { b.result.current[1]({ slot: SLOT }); });
  expect(a.result.current[0]).toMatchObject({ day: '2026-11-22', slot: SLOT, staffId: 'any' });
  expect(b.result.current[0]).toBe(a.result.current[0]);
});

test('drafts are kept per service', async () => {
  setDraft('one', { day: '2026-11-23' });
  expect(getDraft('two').day).toBeNull();
  expect(getDraft('one').day).toBe('2026-11-23');
});

test('the draft survives unmounting the screen', async () => {
  const first = await renderHook(() => useDraft('svc'));
  await act(async () => { first.result.current[1]({ who: 'guest', guest: { name: 'سارة', gender: 'female', phone: '' } }); });
  await first.unmount();
  const second = await renderHook(() => useDraft('svc'));
  expect(second.result.current[0].guest.name).toBe('سارة');
  expect(second.result.current[0].who).toBe('guest');
});

test('clearDraft empties one service and the hook follows', async () => {
  setDraft('svc', { day: '2026-11-22' });
  setDraft('other', { day: '2026-11-24' });
  const h = await renderHook(() => useDraft('svc'));
  await act(async () => { clearDraft('svc'); });
  expect(h.result.current[0]).toEqual(emptyDraft());
  expect(getDraft('other').day).toBe('2026-11-24');
});

test('resetDraftsForTests empties every service', () => {
  setDraft('a', { notes: 'x' });
  setDraft('b', { notes: 'y' });
  resetDraftsForTests();
  expect(getDraft('a').notes).toBe('');
  expect(getDraft('b').notes).toBe('');
});

test('a group draft is kept per business: it starts with me and one guest, together; sign-out clears it', () => {
  const first = getGroupDraft('biz');
  expect(first).toMatchObject({ arrangement: 'together', day: null, start: null, notes: '' });
  expect(first.people.map((p) => [p.self, p.name, p.gender, p.serviceId])).toEqual([[true, '', null, null], [false, '', null, null]]);
  setGroupDraft('biz', { notes: 'x' });
  expect(getGroupDraft('other').notes).toBe('');
  expect(getGroupDraft('biz').notes).toBe('x');
  clearGroupDraft('biz');
  expect(getGroupDraft('biz').notes).toBe('');
  setGroupDraft('biz', { notes: 'y' });
  clearAllDrafts();
  expect(getGroupDraft('biz').notes).toBe('');
});
