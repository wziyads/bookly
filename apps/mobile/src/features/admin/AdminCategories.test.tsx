import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { expectNoAutocorrect, memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { AdminCategories } from './AdminCategories';

test('renaming a category saves it for customers', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  await renderWithProviders(<AdminCategories />, { backend, signedIn: true });
  const field = await screen.findByLabelText(ar.admin.cats.nameArOf.replace('{{name}}', 'سبا'));
  await fireEvent.changeText(field, 'سبا ومساج');
  await fireEvent.press(screen.getByRole('button', { name: ar.admin.cats.saveNamed.replace('{{name}}', 'سبا') }));
  await waitFor(async () => expect((await backend.listCategories()).find((c) => c.slug === 'spa')?.nameAr).toBe('سبا ومساج'));
});

test("the card names the category once; a screen reader hears it with each field", async () => {
  await renderWithProviders(<AdminCategories />, { signedIn: true });
  expect(await screen.findByRole('header', { name: 'سبا' })).toBeTruthy();
  expect(screen.getAllByText(ar.admin.city.nameAr).length).toBeGreaterThan(1);
  expect(screen.queryByText(ar.admin.cats.nameArOf.replace('{{name}}', 'سبا'))).toBeNull();
  expect(screen.getByLabelText(ar.admin.cats.nameEnOf.replace('{{name}}', 'سبا'))).toBeTruthy();
});

test("a category's names are not autocorrected", async () => {
  await renderWithProviders(<AdminCategories />, { signedIn: true });
  expectNoAutocorrect(await screen.findByLabelText(ar.admin.cats.nameArOf.replace('{{name}}', 'سبا')));
  expectNoAutocorrect(screen.getByLabelText(ar.admin.cats.nameEnOf.replace('{{name}}', 'سبا')));
});
