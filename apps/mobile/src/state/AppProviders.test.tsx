import { QueryClient, focusManager, useQuery } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react-native';
import { AppState, Text, type AppStateStatus } from 'react-native';

import { AppProviders } from './AppProviders';

describe('AppProviders and the app coming back to the foreground', () => {
  let handlers: ((state: AppStateStatus) => void)[];
  let subs: jest.Mock[];
  let queryFn: jest.Mock;

  function Probe() {
    const q = useQuery({ queryKey: ['focus-probe'], queryFn });
    return <Text>{String(q.data ?? '')}</Text>;
  }
  const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

  beforeEach(() => {
    handlers = [];
    subs = [];
    queryFn = jest.fn().mockResolvedValue('x');
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, handler: (state: AppStateStatus) => void) => {
      handlers.push(handler);
      const remove = jest.fn();
      subs.push(remove);
      return { remove };
    }) as never);
  });
  afterEach(() => {
    focusManager.setFocused(undefined);
    jest.restoreAllMocks();
  });

  test('coming back to the foreground refetches what is on screen', async () => {
    await render(<AppProviders queryClient={client()}><Probe /></AppProviders>);
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    await act(async () => { handlers.forEach((h) => h('background')); });
    await act(async () => { handlers.forEach((h) => h('active')); });
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
  });

  test('going to the background alone does not refetch', async () => {
    await render(<AppProviders queryClient={client()}><Probe /></AppProviders>);
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    await act(async () => { handlers.forEach((h) => h('background')); });
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  test('unmount removes the AppState listener', async () => {
    const view = await render(<AppProviders queryClient={client()}><Probe /></AppProviders>);
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    // Find the subscription that drives the focus manager, then check that exactly that one is removed.
    const removes: jest.Mock[] = [];
    handlers.forEach((h, i) => { focusManager.setFocused(true); h('background'); if (!focusManager.isFocused()) removes.push(subs[i]); });
    expect(removes).toHaveLength(1);
    expect(removes[0]).not.toHaveBeenCalled();
    focusManager.setFocused(false);
    await view.unmount();
    expect(removes[0]).toHaveBeenCalledTimes(1);
    // Control goes back to React Query's own check (a manual false would stay for good).
    expect(focusManager.isFocused()).toBe(true);
  });
});
