import { act, render, screen } from '@testing-library/react-native';
import { AppState, Text, type AppStateStatus } from 'react-native';

import { riyadhDay } from '@/lib/dates';

import { ClockProvider, realClock, useClock } from './clock';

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

describe('the real clock at Riyadh midnight', () => {
  const Day = () => <Text>{riyadhDay(useClock()())}</Text>;
  let handlers: ((state: AppStateStatus) => void)[];
  let remove: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    handlers = [];
    remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, handler: (state: AppStateStatus) => void) => {
      handlers.push(handler);
      return { remove };
    }) as never);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('the real clock re-renders consumers at Riyadh midnight', async () => {
    jest.setSystemTime(new Date('2026-12-02T20:59:00Z'));
    await render(<ClockProvider now={realClock}><Day /></ClockProvider>);
    expect(screen.getByText('2026-12-02')).toBeTruthy();
    await act(async () => { jest.advanceTimersByTime(61_000); });
    expect(screen.getByText('2026-12-03')).toBeTruthy();
  });

  test('coming back to the foreground on a new day re-renders', async () => {
    jest.setSystemTime(new Date('2026-12-02T09:00:00Z'));
    await render(<ClockProvider now={realClock}><Day /></ClockProvider>);
    expect(screen.getByText('2026-12-02')).toBeTruthy();
    jest.setSystemTime(new Date('2026-12-03T09:00:00Z'));
    await act(async () => { handlers.forEach((h) => h('active')); });
    expect(screen.getByText('2026-12-03')).toBeTruthy();
  });

  // The test renderer keeps timers of its own, so the clock's are told apart by their delay: 12 h 0 m 1 s to midnight.
  const MIDNIGHT_DELAY = 12 * 3_600_000 + 1000;
  const clockTimers = (spy: jest.SpyInstance) => spy.mock.calls.filter(([, ms]) => ms === MIDNIGHT_DELAY);

  test('a fixed clock never schedules a timer', async () => {
    jest.setSystemTime(new Date('2026-12-02T09:00:00Z'));
    const spy = jest.spyOn(global, 'setTimeout');
    await render(<ClockProvider now={() => new Date('2026-12-02T09:00:00Z')}><Day /></ClockProvider>);
    expect(clockTimers(spy)).toHaveLength(0);
    expect(handlers).toHaveLength(0);
  });

  test('unmount removes the timer and the listener', async () => {
    jest.setSystemTime(new Date('2026-12-02T09:00:00Z'));
    const set = jest.spyOn(global, 'setTimeout');
    const clear = jest.spyOn(global, 'clearTimeout');
    const view = await render(<ClockProvider now={realClock}><Day /></ClockProvider>);
    const at = set.mock.calls.findIndex(([, ms]) => ms === MIDNIGHT_DELAY);
    expect(at).toBeGreaterThanOrEqual(0);
    const handle = set.mock.results[at].value;
    await view.unmount();
    expect(clear).toHaveBeenCalledWith(handle);
    expect(remove).toHaveBeenCalled();
  });
});
