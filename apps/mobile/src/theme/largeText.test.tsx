import { screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';

import { renderWithProviders } from '@/test/render';

import { Cover } from './Cover';
import { maxGrowth, type TypeName } from './tokens';
import { Field, Segmented, Txt } from './ui';

// The phone's text size setting: 1 is the normal size, 3.1 the iPhone's largest.
const textSize = (fontScale: number) => Dimensions.set({ window: { ...Dimensions.get('window'), fontScale } });

const statuses = ['بانتظار', 'معتمدة', 'موقوفة', 'مرفوضة', 'مغلقة'].map((label) => ({ value: label, label }));
const styleOf = (name: string) => StyleSheet.flatten(screen.getByRole('radio', { name }).props.style);

test('every text may at least double in size, and a bigger one grows less', async () => {
  const names = Object.keys(maxGrowth) as TypeName[];
  await renderWithProviders(<>{names.map((n) => <Txt key={n} variant={n}>{n}</Txt>)}</>);
  for (const n of names) {
    expect(maxGrowth[n]).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(n).props.maxFontSizeMultiplier).toBe(maxGrowth[n]);
  }
  expect([maxGrowth.title, maxGrowth.heading, maxGrowth.body, maxGrowth.small]).toEqual([...Object.values(maxGrowth)].sort((a, b) => a - b));
});

test('a text can keep its own limit, and what is typed grows like the text around it', async () => {
  await renderWithProviders(<><Txt maxFontSizeMultiplier={1.4}>سبت</Txt><Field label="الاسم" value="" onChangeText={() => {}} /></>);
  expect(screen.getByText('سبت').props.maxFontSizeMultiplier).toBe(1.4);
  expect(screen.getByLabelText('الاسم').props.maxFontSizeMultiplier).toBe(maxGrowth.body);
});

test.each([2, 5])('%i choices share a row equally, and are as wide as their words in large text', async (n) => {
  const choices = <Segmented fit options={statuses.slice(0, n)} value="بانتظار" onChange={() => {}} />;
  const view = await renderWithProviders(choices);
  expect(styleOf('معتمدة').flex).toBe(1);
  expect(screen.getByText('معتمدة').props.numberOfLines).toBe(1);
  await view.unmount();

  textSize(2);
  await renderWithProviders(choices);
  expect(styleOf('معتمدة')).toEqual(expect.objectContaining({ flexGrow: 1 }));
  expect(styleOf('معتمدة').flex).toBeUndefined();
  expect(screen.getByText('معتمدة').props.numberOfLines).toBeUndefined();
});

test("a cover's icon steps aside for large text on it, and stays on a cover without any", async () => {
  textSize(2);
  const view = await renderWithProviders(<Cover categorySlug="spa" height={100} badge="غدًا ٩:٠٠ ص" />);
  expect(screen.getByText('غدًا ٩:٠٠ ص')).toBeTruthy();
  expect(screen.queryByTestId('cover-icon-leaf')).toBeNull();
  await view.rerender(<Cover categorySlug="spa" height={100} />);
  expect(screen.getByTestId('cover-icon-leaf')).toBeTruthy();
});
