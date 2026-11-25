import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { shownOpacity } from '@/test/render';

import { RadioList } from './parts';

const OPTIONS = [{ value: 'all', label: 'الكل' }, { value: 'evening', label: 'سهرة' }];

test('a disabled RadioList shows its choices dimmed, its label not; an enabled one is not dimmed (Plan 29)', async () => {
  await render(<>
    <RadioList label="locked" options={OPTIONS} value="all" onChange={() => {}} disabled />
    <RadioList label="open" options={OPTIONS} value="all" onChange={() => {}} />
  </>);
  expect(StyleSheet.flatten(screen.getByLabelText('locked').props.style).opacity).toBe(0.5);
  for (const radio of within(screen.getByLabelText('locked')).getAllByRole('radio')) expect(shownOpacity(radio)).toBe(0.5);
  expect(shownOpacity(screen.getByText('locked'))).toBe(1);
  for (const radio of within(screen.getByLabelText('open')).getAllByRole('radio')) expect(shownOpacity(radio)).toBe(1);
});
