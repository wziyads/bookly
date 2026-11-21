import { screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test/render';

import { PhotoStrip } from './PhotoStrip';

test('shows one image per photo that has a url', async () => {
  await renderWithProviders(<PhotoStrip photos={['a', 'b', 'c']} urls={{ a: 'file:///a.jpg', b: 'file:///b.jpg' }} />);
  const images = screen.getAllByTestId('business-photo');
  expect(images).toHaveLength(2);
  expect(images[0].props.source).toEqual({ uri: 'file:///a.jpg' });
});

test('shows nothing without photos', async () => {
  await renderWithProviders(<PhotoStrip photos={[]} urls={{}} />);
  expect(screen.queryByTestId('business-photo')).toBeNull();
});
