import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { ClockProvider, useClock } from './clock';

function Now() {
  return <Text>{useClock()().toISOString()}</Text>;
}

test('the provided clock is used', async () => {
  await render(<ClockProvider now={() => new Date('2026-11-22T06:00:00Z')}><Now /></ClockProvider>);
  expect(screen.getByText('2026-11-22T06:00:00.000Z')).toBeTruthy();
});

test('without a provider the real clock is used', async () => {
  const before = Date.now();
  await render(<Now />);
  const shown = Date.parse(screen.getByText(/T/).props.children as string);
  expect(shown).toBeGreaterThanOrEqual(before);
});
