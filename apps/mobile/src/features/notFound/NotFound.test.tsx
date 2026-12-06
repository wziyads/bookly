import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { ar } from '@/i18n/ar';
import { renderWithProviders } from '@/test/render';

import NotFound from '@/app/+not-found';

test('a link that leads nowhere says so and leads home', async () => {
  await renderWithProviders(<NotFound />);
  expect(screen.getByText(ar.notFound.title)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.business.backHome }));
  expect(router.replace).toHaveBeenCalledWith('/');
});
