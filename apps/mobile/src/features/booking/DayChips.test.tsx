import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { I18nManager, ScrollView } from 'react-native';

import { ar } from '@/i18n/ar';
import { renderWithProviders } from '@/test/render';

import { centerOffset, DayChips } from './TimeStep';

// TEST_NOW is 22 November 2026 in Riyadh; 13 days ahead gives 14 chips.
const DAYS = Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 10, 22 + i)).toISOString().slice(0, 10));
const scrollTo = ScrollView.prototype.scrollTo as jest.Mock;

/** The row with its day in state; `onSetter` hands the test a way to choose a day as the step would (not by a tap). */
function Harness({ initial = null, onSetter }: { initial?: string | null; onSetter?: (set: (day: string | null) => void) => void }) {
  const [day, setDay] = useState<string | null>(initial);
  useEffect(() => onSetter?.(setDay), [onSetter]);
  return <DayChips maxDaysAhead={13} day={day} onDay={setDay} />;
}
let choose: (day: string | null) => void = () => {};
const keep = (set: (day: string | null) => void) => { choose = set; };

/** The row is 300 wide; each chip is 90 wide with a gap of 10, in day order from x = 0. */
async function layOut() {
  const row = screen.getByLabelText(ar.booking.days);
  await fireEvent(row, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 48 } } });
  await fireEvent(row, 'contentSizeChange', DAYS.length * 100 - 10, 48);
  for (const [i, d] of DAYS.entries()) {
    await fireEvent(screen.getByTestId(`day-${d}`), 'layout', { nativeEvent: { layout: { x: i * 100, y: 0, width: 90, height: 48 } } });
  }
}

beforeEach(() => scrollTo.mockClear());
afterEach(() => jest.restoreAllMocks());

test('a day chosen for the customer (the first free day) scrolls its chip to the middle of the row', async () => {
  await renderWithProviders(<Harness onSetter={keep} />);
  await layOut();
  expect(scrollTo).not.toHaveBeenCalled();
  await act(async () => choose(DAYS[8]));
  expect(scrollTo).toHaveBeenLastCalledWith({ x: 8 * 100 + 45 - 150, animated: true });
});

test('a chip the customer taps does not move the row', async () => {
  await renderWithProviders(<Harness onSetter={keep} />);
  await layOut();
  await fireEvent.press(within(screen.getByTestId(`day-${DAYS[5]}`)).getByRole('button'));
  expect(within(screen.getByTestId(`day-${DAYS[5]}`)).getByRole('button').props.accessibilityState).toMatchObject({ selected: true });
  expect(scrollTo).not.toHaveBeenCalled();
});

test('coming back with a day already chosen scrolls to it once the row is measured, kept within the row', async () => {
  await renderWithProviders(<Harness initial={DAYS[12]} />);
  expect(scrollTo).not.toHaveBeenCalled();
  await layOut();
  expect(scrollTo).toHaveBeenLastCalledWith({ x: (DAYS.length * 100 - 10) - 300, animated: true });
});

// A guard against turning the offset around for right to left: DayChips does not read isRTL, so this passes only while it
// keeps not doing so. The behaviour itself was checked on the iOS simulator in Arabic.
test('right to left, the row scrolls by the same numbers, not turned around', async () => {
  jest.replaceProperty(I18nManager, 'isRTL', true);
  await renderWithProviders(<Harness onSetter={keep} />);
  await layOut();
  await act(async () => choose(DAYS[8]));
  expect(scrollTo).toHaveBeenLastCalledWith({ x: 8 * 100 + 45 - 150, animated: true });
});

test('the chosen day scrolls once: a later layout does not pull the row back', async () => {
  await renderWithProviders(<Harness onSetter={keep} />);
  await layOut();
  await act(async () => choose(DAYS[8]));
  expect(scrollTo).toHaveBeenCalledTimes(1);
  await layOut();
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

test('a tapped day chosen again for the customer after the day was cleared scrolls to it', async () => {
  await renderWithProviders(<Harness onSetter={keep} />);
  await layOut();
  await fireEvent.press(within(screen.getByTestId(`day-${DAYS[9]}`)).getByRole('button'));
  expect(scrollTo).not.toHaveBeenCalled();
  await act(async () => choose(null));
  await act(async () => choose(DAYS[9]));
  expect(scrollTo).toHaveBeenLastCalledWith({ x: 9 * 100 + 45 - 150, animated: true });
});

test('centerOffset keeps the row within its ends', () => {
  expect(centerOffset(0, 90, 300, 1390)).toBe(0);
  expect(centerOffset(500, 90, 300, 1390)).toBe(395);
  expect(centerOffset(1300, 90, 300, 1390)).toBe(1090);
  expect(centerOffset(100, 90, 300, 200)).toBe(0);
});
