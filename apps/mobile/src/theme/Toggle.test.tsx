import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Toggle } from './Toggle';

test('the switch is level with its label: React Native puts a switch at the top of its row unless told otherwise', async () => {
  await render(<Toggle label="خدمات" value onChange={() => {}} />);
  expect(StyleSheet.flatten(screen.getByRole('switch').props.style).alignSelf).toBe('center');
});
