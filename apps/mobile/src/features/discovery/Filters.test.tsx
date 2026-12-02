import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { renderWithProviders } from '@/test/render';

import { districtSortKey } from './Filters';
import { Search } from './Search';

test('districtSortKey drops one leading «حي» or «حى»', () => {
  expect(districtSortKey('حي الياسمين')).toBe('الياسمين');
  expect(districtSortKey('حى  النخيل')).toBe('النخيل');
  expect(districtSortKey('الربوة')).toBe('الربوة');
});

test('districts sort with «حي» ignored', async () => {
  const backend = createDemoBackend();
  jest.spyOn(backend, 'searchDistricts').mockResolvedValue(['حي الياسمين', 'الربوة', 'حي الصفراء', 'حى النخيل']);
  const spy = jest.spyOn(backend, 'searchBusinesses');
  await renderWithProviders(<Search />, { backend });
  await fireEvent.press(await screen.findByLabelText(ar.search.filters));
  await fireEvent.press(within(screen.getByLabelText(ar.city.label)).getByText('بريدة'));
  const row = within(await screen.findByLabelText(ar.search.district));
  await row.findByText('الربوة');
  const labels = row.getAllByText(/./).map((n) => n.props.children);
  expect(labels).toEqual([ar.search.allDistricts, 'الربوة', 'حي الصفراء', 'حى النخيل', 'حي الياسمين']);
  await fireEvent.press(row.getByText('حى النخيل'));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ district: 'حى النخيل' })));
});
