import { act } from '@testing-library/react-native';
import { useEffect } from 'react';

import { renderWithProviders } from '@/test/render';

import { aqk, useAdminAction } from './adminQueries';
import { qk } from './queries';

test('an admin action refreshes admin lists, search, cities and categories', async () => {
  const hooks = {} as { action: ReturnType<typeof useAdminAction<void, void>> };
  function Probe() {
    const action = useAdminAction<void, void>(async () => {});
    useEffect(() => { hooks.action = action; });
    return null;
  }
  const r = await renderWithProviders(<Probe />, { signedIn: true });
  const spy = jest.spyOn(r.queryClient, 'invalidateQueries');
  await act(async () => { await hooks.action.mutateAsync(); });
  const keys = spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
  expect(keys).toEqual(expect.arrayContaining([aqk.all, qk.searchAll, qk.cities, qk.categories].map((k) => JSON.stringify(k))));
});
