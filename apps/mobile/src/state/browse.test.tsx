import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { renderWithProviders } from '@/test/render';

import { useAuth } from './AuthProvider';
import { useBrowse } from './browse';

function Probe() {
  const b = useBrowse();
  if (!b.ready) return <Text>loading</Text>;
  return (
    <>
      <Text testID="state">{`${b.cityId ?? 'none'}|${b.gender ?? 'none'}`}</Text>
      <Pressable onPress={() => { b.setCity('city-1'); b.setGender('female'); }}><Text>choose</Text></Pressable>
    </>
  );
}

test('starts from the profile gender when nothing was chosen', async () => {
  await renderWithProviders(<Probe />, { signedIn: true });
  await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('none|male'));
});

test('starts empty without a profile', async () => {
  await renderWithProviders(<Probe />);
  expect(await screen.findByText('none|none')).toBeTruthy();
});

test('choices are saved under the browse key and restored', async () => {
  const first = await renderWithProviders(<Probe />, { signedIn: true });
  await fireEvent.press(await screen.findByText('choose'));
  expect(screen.getByTestId('state').props.children).toBe('city-1|female');
  await waitFor(async () => expect(JSON.parse((await AsyncStorage.getItem('browse')) ?? '{}')).toEqual({ cityId: 'city-1', gender: 'female' }));
  await first.unmount();
  await renderWithProviders(<Probe />, { signedIn: true });
  // The saved choice beats the profile's gender (male).
  await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('city-1|female'));
});

test('signing out resets the browse choice for the next person', async () => {
  function Out() {
    const { signOut } = useAuth();
    return <Pressable onPress={() => void signOut()}><Text>out</Text></Pressable>;
  }
  await renderWithProviders(<><Probe /><Out /></>, { signedIn: true });
  await fireEvent.press(await screen.findByText('choose'));
  expect(screen.getByTestId('state').props.children).toBe('city-1|female');
  await fireEvent.press(screen.getByText('out'));
  await waitFor(() => expect(screen.getByTestId('state').props.children).toBe('none|none'));
  await waitFor(async () => expect(JSON.parse((await AsyncStorage.getItem('browse')) ?? '{}')).toEqual({ cityId: null, gender: null }));
});
