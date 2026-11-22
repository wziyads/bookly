import { act } from '@testing-library/react-native';
import { useEffect } from 'react';

import { SEED } from '@/data/demo/seed';
import { AppError } from '@/lib/errors';
import { renderWithProviders } from '@/test/render';

import { qk, useCancelBooking, useCreateBooking } from './queries';

type Hooks = { create: ReturnType<typeof useCreateBooking>; cancel: ReturnType<typeof useCancelBooking> };

async function setup() {
  const hooks = {} as Hooks;
  function Probe() {
    const create = useCreateBooking();
    const cancel = useCancelBooking();
    useEffect(() => { hooks.create = create; hooks.cancel = cancel; });
    return null;
  }
  const r = await renderWithProviders(<Probe />, { signedIn: true });
  const spy = jest.spyOn(r.queryClient, 'invalidateQueries');
  const keys = () => spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
  return { hooks, r, keys };
}

test('creating a booking refreshes slots, my bookings and search', async () => {
  const { hooks, keys } = await setup();
  await act(async () => { await hooks.create.mutateAsync({ serviceId: SEED.ids.barberHaircut, start: '2026-11-22T06:30:00.000Z' }); });
  expect(keys()).toEqual(expect.arrayContaining([JSON.stringify(qk.slots), JSON.stringify(qk.myBookings), JSON.stringify(qk.searchAll)]));
});

test('cancelling (even a failed one) refreshes search too', async () => {
  const { hooks, keys } = await setup();
  await act(async () => { await hooks.cancel.mutateAsync('missing').catch((e) => expect(e).toBeInstanceOf(AppError)); });
  expect(keys()).toContain(JSON.stringify(qk.searchAll));
});

test('a booking change also refreshes the earliest free times on cards', async () => {
  const { hooks, keys } = await setup();
  await act(async () => { await hooks.create.mutateAsync({ serviceId: SEED.ids.barberHaircut, start: '2026-11-22T06:30:00.000Z' }); });
  expect(keys()).toContain(JSON.stringify(qk.nextFreeAll));
});
