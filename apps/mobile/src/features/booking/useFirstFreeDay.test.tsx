import { act, renderHook } from '@testing-library/react-native';

import { useFirstFreeDay } from './useFirstFreeDay';

const DAYS = ['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25'];

function deferred() {
  let resolve!: (n: number) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<number>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const flush = () => act(async () => { await new Promise((r) => setImmediate(r)); });

type Props = { day: string | null; key_: string };
async function setup(probe: (d: string) => Promise<number>, onFound = jest.fn()) {
  const hook = await renderHook(
    (p: Props) => useFirstFreeDay({ days: DAYS, day: p.day, enabled: true, key: p.key_, probe, onFound }),
    { initialProps: { day: null, key_: 'A' } as Props },
  );
  return { ...hook, onFound };
}

describe('useFirstFreeDay', () => {
  it('the first day with a start is chosen', async () => {
    const counts: Record<string, number> = { [DAYS[0]]: 0, [DAYS[1]]: 0, [DAYS[2]]: 3 };
    const probe = jest.fn(async (d: string) => counts[d] ?? 9);
    const { onFound, result } = await setup(probe);
    await flush();
    expect(onFound).toHaveBeenCalledTimes(1);
    expect(onFound).toHaveBeenCalledWith(DAYS[2]);
    expect(probe.mock.calls.map((c) => c[0])).toEqual(DAYS.slice(0, 3));
    expect(result.current.probing).toBe(false);
  });

  it('none free leaves nothing chosen', async () => {
    const probe = jest.fn(async (_d: string) => 0);
    const { onFound, result } = await setup(probe);
    await flush();
    expect(onFound).not.toHaveBeenCalled();
    expect(result.current.probing).toBe(false);
    expect(probe.mock.calls.map((c) => c[0])).toEqual(DAYS);
  });

  it('a failed probe stops', async () => {
    const probe = jest.fn(async (d: string) => {
      if (d === DAYS[1]) throw new Error('boom');
      return 0;
    });
    const { onFound, result } = await setup(probe);
    await flush();
    expect(onFound).not.toHaveBeenCalled();
    expect(result.current.probing).toBe(false);
    expect(probe.mock.calls.map((c) => c[0])).toEqual([DAYS[0], DAYS[1]]);
  });

  it('a day set while probing wins', async () => {
    const d1 = deferred();
    const probe = jest.fn((d: string) => (d === DAYS[0] ? d1.promise : Promise.resolve(0)));
    const { onFound, rerender } = await setup(probe);
    await rerender({ day: DAYS[3], key_: 'A' });
    d1.resolve(3);
    await flush();
    expect(onFound).not.toHaveBeenCalled();
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('a new key restarts', async () => {
    const a = deferred();
    let call = 0;
    const probe = jest.fn((d: string) => (call++ === 0 ? a.promise : Promise.resolve(d === DAYS[1] ? 2 : 0)));
    const { onFound, rerender } = await setup(probe);
    await rerender({ day: null, key_: 'B' });
    a.resolve(3);
    await flush();
    expect(onFound).toHaveBeenCalledTimes(1);
    expect(onFound).toHaveBeenCalledWith(DAYS[1]);
    expect(onFound).not.toHaveBeenCalledWith(DAYS[0]);
  });

  it('unmount stops', async () => {
    const d1 = deferred();
    const probe = jest.fn((_d: string) => d1.promise);
    const { onFound, unmount } = await setup(probe);
    await unmount();
    d1.resolve(3);
    await flush();
    expect(onFound).not.toHaveBeenCalled();
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('a day already set never probes', async () => {
    const probe = jest.fn(async (_d: string) => 3);
    const hook = await renderHook(() => useFirstFreeDay({ days: DAYS, day: DAYS[1], enabled: true, key: 'A', probe, onFound: jest.fn() }));
    await flush();
    expect(probe).not.toHaveBeenCalled();
    expect(hook.result.current.probing).toBe(false);
  });

  it('not enabled never probes', async () => {
    const probe = jest.fn(async (_d: string) => 3);
    await renderHook(() => useFirstFreeDay({ days: DAYS, day: null, enabled: false, key: 'A', probe, onFound: jest.fn() }));
    await flush();
    expect(probe).not.toHaveBeenCalled();
  });
});
