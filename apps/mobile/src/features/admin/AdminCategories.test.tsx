import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { AdminCategories } from './AdminCategories';

test('renaming a category saves it for customers', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  await renderWithProviders(<AdminCategories />, { backend, signedIn: true });
  const field = await screen.findByLabelText(ar.admin.cats.nameArOf.replace('{{name}}', 'سبا'));
  await fireEvent.changeText(field, 'سبا ومساج');
  await fireEvent.press(screen.getByRole('button', { name: ar.admin.cats.saveNamed.replace('{{name}}', 'سبا') }));
  await waitFor(async () => expect((await backend.listCategories()).find((c) => c.slug === 'spa')?.nameAr).toBe('سبا ومساج'));
});
