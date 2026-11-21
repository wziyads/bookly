import { render, screen } from '@testing-library/react-native';

import { Screen } from './ui';

type Json = { type: string; props: Record<string, unknown>; children?: Json[] | null };
const find = (n: Json | Json[] | null, type: string): Json | undefined => {
  if (!n) return undefined;
  if (Array.isArray(n)) return n.map((c) => find(c, type)).find(Boolean);
  if (typeof n === 'string') return undefined;
  return n.type === type ? n : find(n.children ?? null, type);
};

test('a scrolling screen handles the keyboard', async () => {
  await render(<Screen scroll><></></Screen>);
  const props = find(screen.toJSON() as unknown as Json, 'RCTScrollView')!.props;
  expect(props.automaticallyAdjustKeyboardInsets).toBe(true);
  expect(props.keyboardDismissMode).toBe('interactive'); // jest runs as iOS
  expect(props.keyboardShouldPersistTaps).toBe('handled');
});
