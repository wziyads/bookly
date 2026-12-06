import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import type { BusinessSummary } from '@/data/types';
import { renderWithProviders } from '@/test/render';

import { useSearchPages } from './queries';

const row = (n: number): BusinessSummary => ({ id: `b${n}`, nameAr: `n${n}`, nameEn: '', categorySlug: 'barber', cityId: 'c', district: '', districtEn: '', serves: 'men', minPrice: 1, hasFemaleStaff: false, coverPath: null });
const rows = (from: number, count: number) => Array.from({ length: count }, (_, i) => row(from + i));

function backendWith(total: number) {
  const backend = createDemoBackend();
  const calls: { limit?: number; offset?: number }[] = [];
  backend.searchBusinesses = async (f) => {
    calls.push({ limit: f.limit, offset: f.offset });
    const all = rows(0, total);
    return all.slice(f.offset ?? 0, (f.offset ?? 0) + (f.limit ?? 20));
  };
  return { backend, calls };
}

function Probe() {
  const q = useSearchPages({ category: 'barber' });
  return (
    <>
      <Text testID="count">{String(q.data?.pages.flat().length ?? 0)}</Text>
      <Text testID="more">{String(q.hasNextPage)}</Text>
      <Pressable onPress={() => q.fetchNextPage()}><Text>next</Text></Pressable>
    </>
  );
}

test('pages of 20 accumulate and stop on a short page', async () => {
  const { backend, calls } = backendWith(45);
  await renderWithProviders(<Probe />, { backend });
  await waitFor(() => expect(screen.getByTestId('count').props.children).toBe('20'));
  expect(screen.getByTestId('more').props.children).toBe('true');
  await fireEvent.press(screen.getByText('next'));
  await waitFor(() => expect(screen.getByTestId('count').props.children).toBe('40'));
  await fireEvent.press(screen.getByText('next'));
  await waitFor(() => expect(screen.getByTestId('count').props.children).toBe('45'));
  expect(screen.getByTestId('more').props.children).toBe('false');
  expect(calls).toEqual([{ limit: 20, offset: 0 }, { limit: 20, offset: 20 }, { limit: 20, offset: 40 }]);
});
