import { screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { renderWithProviders } from '@/test/render';

import { Txt } from './ui';

const PHONE = '+966500000101';

afterEach(() => jest.restoreAllMocks());

test("Android ignores writingDirection, so there a left-to-right text is isolated: the plus stays in front of the number", async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await renderWithProviders(<Txt ltr testID="t">{PHONE}</Txt>);
  expect(screen.getByTestId('t').props.children).toBe(`\u2066${PHONE}\u2069`);
});

test('an iPhone reads writingDirection, and the text stays as it is', async () => {
  await renderWithProviders(<Txt ltr testID="t">{PHONE}</Txt>);
  const t = screen.getByTestId('t');
  expect(t.props.children).toBe(PHONE);
  expect(t.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ writingDirection: 'ltr' })]));
});

test('without ltr nothing changes', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await renderWithProviders(<Txt testID="t">{PHONE}</Txt>);
  expect(screen.getByTestId('t').props.children).toBe(PHONE);
});

test("a label sized to its own text keeps its last word on Android: the default line breaking moved it to a hidden second line", async () => {
  await renderWithProviders(<Txt testID="t">تغيير إلى: لم يحضر</Txt>);
  expect(screen.getByTestId('t').props.textBreakStrategy).toBe('simple');
});
