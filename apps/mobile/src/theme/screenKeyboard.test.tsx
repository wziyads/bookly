import { render } from '@testing-library/react-native';
import { KeyboardAvoidingView, Platform, Text } from 'react-native';

import { Screen } from './ui';

afterEach(() => jest.restoreAllMocks());

const behaviors = async () => {
  const draw = jest.spyOn(KeyboardAvoidingView.prototype, 'render');
  await render(<Screen scroll><Text>notes</Text></Screen>);
  return draw.mock.contexts.map((c) => (c as KeyboardAvoidingView).props.behavior);
};

test('Android: a page makes room for the keyboard itself; drawn under the system bars, the window no longer shrinks for it', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  expect(await behaviors()).toContain('padding');
});

test('an iPhone keeps moving the page with the scroll view alone', async () => {
  expect(await behaviors()).toEqual([]);
});
