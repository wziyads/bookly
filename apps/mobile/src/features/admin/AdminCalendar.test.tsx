import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { AdminCalendar } from './AdminCalendar';

const move = (edge: 'start' | 'end', dir: 'earlier' | 'later') => ar.admin.cal.move
  .replace('{{edge}}', ar.admin.cal[edge]).replace('{{kind}}', ar.admin.cal.kinds.ramadan).replace('{{year}}', '١٤٤٨').replace('{{dir}}', ar.admin.cal[dir]);
const save = ar.admin.cal.saveNamed.replace('{{kind}}', ar.admin.cal.kinds.ramadan).replace('{{year}}', '١٤٤٨');

test('moving Ramadan a day earlier saves the new dates and marks it adjusted', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const spy = jest.spyOn(backend.admin, 'setPeriod');
  await renderWithProviders(<AdminCalendar />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: move('start', 'earlier') }));
  await fireEvent.press(screen.getByRole('button', { name: move('end', 'earlier') }));
  await fireEvent.press(screen.getByRole('button', { name: save }));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.any(String), '2027-02-07', '2027-03-07'));
  expect(await screen.findByText(ar.admin.cal.adjusted)).toBeTruthy();
});

test('a move of four days shows why it was refused', async () => {
  await renderWithProviders(<AdminCalendar />, { signedIn: true });
  for (let i = 0; i < 4; i++) {
    await fireEvent.press(await screen.findByRole('button', { name: move('start', 'earlier') }));
    await fireEvent.press(screen.getByRole('button', { name: move('end', 'earlier') }));
  }
  await fireEvent.press(screen.getByRole('button', { name: save }));
  expect(await screen.findByText(ar.errors.invalid)).toBeTruthy();
});
