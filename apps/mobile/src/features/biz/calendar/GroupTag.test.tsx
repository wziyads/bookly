import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, within } from '@testing-library/react-native';

import type { Backend } from '@/data/backend';
import { ar } from '@/i18n/ar';
import { demoOwner, DEMO_USER } from '@/test/biz';
import { renderWithProviders, setMockParams } from '@/test/render';

import { BizGate } from '../BizGate';
import { BizBookingDetail } from './BizBookingDetail';
import { Calendar } from './Calendar';
import { separateNumbers } from '@/lib/separator';

const RANGE = ['2026-11-21T21:00:00.000Z', '2026-11-22T21:00:00.000Z'] as const;
const TAG = separateNumbers(ar.bizCal.group.replace('{{n}}', '٣'), 'ar');

/** The demo owner's sample business, with one upcoming app booking reported as a person of a group of three. */
async function setup(group: { groupId: string | null; groupSize: number | null } = { groupId: 'g1', groupSize: 3 }) {
  const { backend, businessId } = await demoOwner();
  const today = await backend.biz.bookings(businessId, ...RANGE);
  const visit = today.find((b) => b.status === 'confirmed' && b.source === 'app' && Date.parse(b.start) > Date.parse('2026-11-22T06:00:00Z'))!;
  const real = backend.biz.bookings.bind(backend.biz);
  jest.spyOn(backend.biz, 'bookings').mockImplementation(async (...args: Parameters<Backend['biz']['bookings']>) =>
    (await real(...args)).map((b) => (b.id === visit.id ? { ...b, ...group } : b)));
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  return { backend, visit };
}

beforeEach(() => { jest.restoreAllMocks(); });

test('the calendar card tags a person of a group with the group size', async () => {
  const { backend, visit } = await setup();
  await renderWithProviders(<BizGate><Calendar /></BizGate>, { backend });
  const card = await screen.findByTestId(`booking-${visit.id}`);
  expect(within(card).getByText(TAG)).toBeTruthy();
  expect(card.props.accessibilityLabel).toContain(TAG);
  expect(screen.getAllByText(TAG)).toHaveLength(1);
});

test('the detail tags the group, and cancelling says the upcoming group goes with it', async () => {
  const { backend, visit } = await setup();
  setMockParams({ id: visit.id, day: '2026-11-22' });
  await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend });
  await screen.findByText(visit.serviceNameAr);
  expect(screen.getByText(TAG)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.cancel }));
  expect(screen.getByText(ar.bizCal.cancelGroupBody.replace('{{people}}', '٣ أشخاص'))).toBeTruthy();
  expect(screen.queryByText(ar.bizCal.cancelBody)).toBeNull();
});

test('a single booking has no group tag and the usual cancel text', async () => {
  const { backend, visit } = await setup({ groupId: null, groupSize: null });
  setMockParams({ id: visit.id, day: '2026-11-22' });
  await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend });
  await screen.findByText(visit.serviceNameAr);
  expect(screen.queryByText(TAG)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.cancel }));
  expect(screen.getByText(ar.bizCal.cancelBody)).toBeTruthy();
});
