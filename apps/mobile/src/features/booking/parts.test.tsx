import { act, screen } from '@testing-library/react-native';
import { BackHandler, Platform } from 'react-native';

import { renderWithProviders, setMockFocused } from '@/test/render';

import { StepHeader } from './parts';

/** The phone's back button: the newest listener answers first, as in Android. Returns whether one did. */
function phoneBack() {
  const listeners: (() => boolean | null | undefined)[] = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, listener) => {
    const one = listener as () => boolean;
    listeners.push(one);
    return { remove: () => void listeners.splice(listeners.indexOf(one), 1) };
  });
  return () => [...listeners].reverse().some((l) => l());
}

afterEach(() => jest.restoreAllMocks());

test("Android's back button goes one step back, like the link on the page", async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const press = phoneBack();
  const onBack = jest.fn();
  const { unmount } = await renderWithProviders(<StepHeader title="t" n={2} total={4} onBack={onBack} />);
  expect(screen.getByRole('header', { name: 't' })).toBeTruthy();
  expect(press()).toBe(true); // answered here, so the router does not also leave the booking
  expect(onBack).toHaveBeenCalledTimes(1);
  await act(async () => setMockFocused(false)); // a page is open above the booking
  expect(press()).toBe(false);
  await act(async () => setMockFocused(true));
  expect(press()).toBe(true);
  await unmount();
  expect(press()).toBe(false);
  expect(onBack).toHaveBeenCalledTimes(2);
});

test('an iPhone has no such button', async () => {
  phoneBack();
  await renderWithProviders(<StepHeader title="t" n={2} total={4} onBack={jest.fn()} />);
  expect(BackHandler.addEventListener).not.toHaveBeenCalled();
});
