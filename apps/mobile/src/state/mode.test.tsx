import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { DEMO_USER } from '@/test/biz';
import { renderWithProviders } from '@/test/render';

import { useAuth } from './AuthProvider';
import { useMode } from './mode';

function Probe() {
  const m = useMode();
  const { signOut } = useAuth();
  return (
    <>
      <Text testID="mode">{m.ready ? `${m.mode}|${m.businessId ?? '-'}` : 'loading'}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="enter" onPress={() => void m.enterBusiness('b1')} />
      <Pressable accessibilityRole="button" accessibilityLabel="leave" onPress={() => void m.leaveBusiness()} />
      <Pressable accessibilityRole="button" accessibilityLabel="out" onPress={() => void signOut()} />
    </>
  );
}
const modeText = () => screen.getByTestId('mode').props.children as string;
const stored = async () => JSON.parse((await AsyncStorage.getItem('mode')) ?? 'null');

test('entering business mode saves it for this user', async () => {
  await renderWithProviders(<Probe />, { signedIn: true });
  await waitFor(() => expect(modeText()).toBe('customer|-'));
  await fireEvent.press(screen.getByRole('button', { name: 'enter' }));
  await waitFor(() => expect(modeText()).toBe('business|b1'));
  expect(await stored()).toEqual({ userId: DEMO_USER, businessId: 'b1' });
});

test('a remembered business for the same user is restored at start', async () => {
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId: 'b1' }));
  await renderWithProviders(<Probe />, { signedIn: true });
  await waitFor(() => expect(modeText()).toBe('business|b1'));
});

test('leaving goes back to customer mode and forgets the business', async () => {
  await renderWithProviders(<Probe />, { signedIn: true });
  await waitFor(() => expect(modeText()).toBe('customer|-'));
  await fireEvent.press(screen.getByRole('button', { name: 'enter' }));
  await waitFor(() => expect(modeText()).toBe('business|b1'));
  await fireEvent.press(screen.getByRole('button', { name: 'leave' }));
  await waitFor(() => expect(modeText()).toBe('customer|-'));
  expect(await AsyncStorage.getItem('mode')).toBeNull();
});

test('a business remembered for another user is ignored and forgotten', async () => {
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: 'someone-else', businessId: 'b1' }));
  await renderWithProviders(<Probe />, { signedIn: true });
  await waitFor(() => expect(modeText()).toBe('customer|-'));
  expect(await AsyncStorage.getItem('mode')).toBeNull();
});

test('signing out drops business mode', async () => {
  await renderWithProviders(<Probe />, { signedIn: true });
  await waitFor(() => expect(modeText()).toBe('customer|-'));
  await fireEvent.press(screen.getByRole('button', { name: 'enter' }));
  await waitFor(() => expect(modeText()).toBe('business|b1'));
  await fireEvent.press(screen.getByRole('button', { name: 'out' }));
  await waitFor(() => expect(modeText()).toBe('customer|-'));
  expect(await AsyncStorage.getItem('mode')).toBeNull();
});

test('signed out, the mode is customer', async () => {
  await renderWithProviders(<Probe />);
  await waitFor(() => expect(modeText()).toBe('customer|-'));
});
