import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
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
  jest.spyOn(backend, 'searchDistricts').mockResolvedValue(['حي الياسمين', 'الربوة', 'حي الصفراء', 'حى النخيل'].map((district) => ({ district, districtEn: '' })));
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

describe('English labels (0063)', () => {
  const OPTIONS = [
    { district: 'حي الصفراء', districtEn: 'Al Safra' },
    { district: 'حي النخيل', districtEn: '' },
    { district: 'حي الياسمين', districtEn: 'Al Yasmin' },
  ];
  async function openDistricts(lang: 'ar' | 'en') {
    const backend = createDemoBackend();
    jest.spyOn(backend, 'searchDistricts').mockResolvedValue(OPTIONS);
    const spy = jest.spyOn(backend, 'searchBusinesses');
    await renderWithProviders(<Search />, { backend, lang });
    await fireEvent.press(await screen.findByLabelText(lang === 'en' ? en.search.filters : ar.search.filters));
    await fireEvent.press(within(screen.getByLabelText(lang === 'en' ? en.city.label : ar.city.label)).getByText(lang === 'en' ? 'Buraydah' : 'بريدة'));
    return { spy, row: within(await screen.findByLabelText(lang === 'en' ? en.search.district : ar.search.district)) };
  }

  test('in English the chips show the English labels, the Arabic one where there is none, and the search uses the Arabic key', async () => {
    const { spy, row } = await openDistricts('en');
    await row.findByText('Al Safra');
    const labels = row.getAllByText(/./).map((n) => n.props.children);
    expect(labels).toEqual([en.search.allDistricts, 'Al Safra', 'Al Yasmin', 'حي النخيل']);
    expect(row.queryByText('حي الصفراء')).toBeNull();
    await fireEvent.press(row.getByText('Al Safra'));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ district: 'حي الصفراء' })));
  });

  test('in Arabic the Arabic labels show even when English ones exist', async () => {
    const { spy, row } = await openDistricts('ar');
    await row.findByText('حي الصفراء');
    expect(row.queryByText('Al Safra')).toBeNull();
    await fireEvent.press(row.getByText('حي الصفراء'));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ district: 'حي الصفراء' })));
  });
});
