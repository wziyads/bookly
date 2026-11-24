import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { Button } from './ui';
import { PressableScale } from './motion';

// The phone asks for reduced motion: presses dim instead of moving.
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated'), useReducedMotion: () => true }));

test('with reduced motion, the press dim keeps a style\'s own opacity (a disabled button stays faded)', async () => {
  await render(<><PressableScale accessibilityLabel="faded" disabled style={{ opacity: 0.5 }}><Text>faded</Text></PressableScale>
    <Button label="off" disabled onPress={() => {}} /></>);
  expect(screen.getByLabelText('faded')).toHaveAnimatedStyle({ opacity: 0.5 });
  expect(screen.getByLabelText('off')).toHaveAnimatedStyle({ opacity: 0.5 });
});
