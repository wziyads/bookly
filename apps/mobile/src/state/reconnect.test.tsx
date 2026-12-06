import { onlineManager, useMutation, useQuery } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';
import { Platform, Pressable, Text } from 'react-native';

import { AppProviders, makeQueryClient } from './AppProviders';

const listen = addNetworkStateListener as jest.Mock;
const current = getNetworkStateAsync as jest.Mock;
const online: NetworkState = { isConnected: true, isInternetReachable: true };
const offline: NetworkState = { isConnected: false, isInternetReachable: false };

describe('AppProviders and the connection coming back', () => {
  let remove: jest.Mock;
  let queryFn: jest.Mock;
  let mutationFn: jest.Mock;

  function Probe() {
    const q = useQuery({ queryKey: ['online-probe'], queryFn });
    const m = useMutation({ mutationFn });
    return (
      <>
        <Text>{q.isPending ? 'loading' : q.isError ? 'failed' : String(q.data)}</Text>
        <Pressable accessibilityRole="button" onPress={() => m.mutate()}><Text>send</Text></Pressable>
        <Text>{`mutation ${m.status}`}</Text>
      </>
    );
  }
  /** What the phone reports. Every listener hears it, as on a device. */
  const report = (state: NetworkState) => act(async () => { listen.mock.calls.forEach(([handler]) => handler(state)); });
  /** The app's own client, whose defaults are what is tested here, without the clean-up timers that keep Jest waiting. */
  const open = () => {
    const client = makeQueryClient();
    const { queries, mutations } = client.getDefaultOptions();
    client.setDefaultOptions({ queries: { ...queries, gcTime: Infinity }, mutations: { ...mutations, gcTime: Infinity } });
    return render(<AppProviders queryClient={client}><Probe /></AppProviders>);
  };

  beforeEach(() => {
    remove = jest.fn();
    queryFn = jest.fn().mockResolvedValue('data');
    mutationFn = jest.fn().mockResolvedValue('sent');
    listen.mockReset().mockReturnValue({ remove });
    current.mockReset().mockResolvedValue(online);
  });
  afterEach(() => {
    onlineManager.setOnline(true);
    jest.restoreAllMocks();
  });

  test('getting the connection back refetches what is on screen, once', async () => {
    await open();
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    await report(offline);
    expect(queryFn).toHaveBeenCalledTimes(1);
    await report(online);
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    await report(online); // Wi-Fi to mobile data, say: still connected, nothing to catch up on
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  test('connected to a network that has no internet yet counts as offline', async () => {
    await open();
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
    await report(offline);
    await report({ isConnected: true, isInternetReachable: false });
    expect(queryFn).toHaveBeenCalledTimes(1);
    await report(online);
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
  });

  test('an app opened without a connection loads by itself when it arrives', async () => {
    current.mockResolvedValue(offline); // Android reports only changes, so the state at the start is asked for
    queryFn.mockRejectedValueOnce(new Error('boom'));
    await open();
    expect(await screen.findByText('failed')).toBeTruthy();
    await report(online);
    expect(await screen.findByText('data')).toBeTruthy();
  });

  test('a change heard first wins over a late answer about the start', async () => {
    let answer: (s: NetworkState) => void = () => {};
    current.mockReturnValue(new Promise<NetworkState>((resolve) => { answer = resolve; }));
    await open();
    await report(online);
    await act(async () => { answer(offline); });
    expect(onlineManager.isOnline()).toBe(true);
  });

  test('without a connection a screen still tries and shows its error, not endless loading', async () => {
    current.mockResolvedValue(offline);
    onlineManager.setOnline(false); // known to be offline before the screen opens
    queryFn.mockRejectedValue(new Error('boom'));
    await open();
    expect(await screen.findByText('failed')).toBeTruthy();
  });

  test('a tap without a connection fails there and then: it is never kept and sent later', async () => {
    await open();
    await report(offline);
    mutationFn.mockRejectedValueOnce(new Error('no connection'));
    await fireEvent.press(screen.getByText('send'));
    expect(await screen.findByText('mutation error')).toBeTruthy();
    expect(mutationFn).toHaveBeenCalledTimes(1);
    await report(online);
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    expect(mutationFn).toHaveBeenCalledTimes(1);
  });

  test('a phone that cannot say is taken as online', async () => {
    current.mockRejectedValue(new Error('no network module'));
    await open();
    expect(await screen.findByText('data')).toBeTruthy();
    expect(onlineManager.isOnline()).toBe(true);
  });

  test('unmount stops listening and leaves React Query online', async () => {
    const view = await open();
    await report(offline);
    expect(onlineManager.isOnline()).toBe(false);
    await view.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(onlineManager.isOnline()).toBe(true);
  });

  test('the web keeps the browser events React Query already listens to', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    await open();
    expect(listen).not.toHaveBeenCalled();
    os.restore();
  });
});
