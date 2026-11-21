import { screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { renderWithProviders } from '@/test/render';

import { ServesBadge } from './ServesBadge';

test.each([['men', ar.serves.men, 'رجال'], ['women', ar.serves.women, 'نساء'], ['both', ar.serves.both, 'رجال ونساء']] as const)(
  '%s is written out in words',
  async (serves, text, literal) => {
    await renderWithProviders(<ServesBadge serves={serves} />);
    expect(text).toBe(literal);
    expect(screen.getByText(literal)).toBeTruthy();
  },
);
