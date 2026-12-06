import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, I18nManager, StyleSheet } from 'react-native';

import { ar } from '@/i18n/ar';
import type { AppErrorCode } from '@/lib/errors';
import { shownOpacity } from '@/test/render';

import { space } from './tokens';
import { AboveTabs, Button, ErrorState, ErrorText, Field, Loading, Screen, Segmented, Txt } from './ui';

// The app's own direction (Arabic sets it right-to-left), which can differ from the phone's language.
let appIsRTL = false;
Object.defineProperty(I18nManager, 'isRTL', { configurable: true, get: () => appIsRTL });
afterEach(() => { appIsRTL = false; });

test('a screen keeps clear of the phone\'s bottom bar, except above the tabs: the tab bar already does', async () => {
  const edges = () => screen.toJSON()!.props.edges;
  await render(<Screen><Txt>x</Txt></Screen>);
  expect(edges()).toMatchObject({ top: 'additive', bottom: 'additive' });
  await render(<AboveTabs value><Screen><Txt>x</Txt></Screen></AboveTabs>);
  expect(edges()).toMatchObject({ top: 'additive', bottom: 'off' });
});

test('a loading button cannot be pressed', async () => {
  const onPress = jest.fn();
  await render(<Button label="x" onPress={onPress} loading />);
  await fireEvent.press(screen.getByRole('button'));
  expect(onPress).not.toHaveBeenCalled();
});

test('a compact Loading sits inside a section: it does not stretch and its padding is smaller than a screen one', async () => {
  const box = () => StyleSheet.flatten(screen.getByLabelText(ar.common.loading).parent!.props.style);
  await render(<Loading />);
  expect(box()).toMatchObject({ flex: 1, padding: space.xxl });
  await render(<Loading compact />);
  expect(box().flex).toBeUndefined();
  expect(box().padding).toBeUndefined();
  expect(box().paddingVertical).toBe(space.lg);
});

test('ErrorState shows the translated message for its code', async () => {
  await render(<ErrorState code="network" />);
  expect(screen.getByText(ar.errors.network)).toBeTruthy();
});

test('ErrorState falls back to the unknown message for a code without a string', async () => {
  await render(<ErrorState code={'not_a_code' as AppErrorCode} />);
  expect(screen.getByText(ar.errors.unknown)).toBeTruthy();
});

test('a Field for a name or code turns autocorrect and spell check off; other fields keep the keyboard defaults', async () => {
  await render(<><Field label="name" value="" onChangeText={() => {}} noAutocorrect /><Field label="note" value="" onChangeText={() => {}} /></>);
  expect(screen.getByLabelText('name').props).toMatchObject({ autoCorrect: false, spellCheck: false });
  expect(screen.getByLabelText('note').props.autoCorrect).toBeUndefined();
  expect(screen.getByLabelText('note').props.spellCheck).toBeUndefined();
});

test("a Field's typed text lines up with the app's direction", async () => {
  // On iOS React Native turns 'auto' in a text input into left even in Arabic, so the side is set explicitly.
  appIsRTL = true;
  await render(<Field label="rtl" value="" onChangeText={() => {}} />);
  expect(StyleSheet.flatten(screen.getByLabelText('rtl').props.style).textAlign).toBe('right');
  appIsRTL = false;
  await render(<Field label="ltr" value="" onChangeText={() => {}} />);
  expect(StyleSheet.flatten(screen.getByLabelText('ltr').props.style).textAlign).toBe('left');
});

test('a Field that takes no typing is dimmed, its prefix with it; an editable one is not (Plan 29)', async () => {
  await render(<>
    <Field label="locked" value="5" onChangeText={() => {}} editable={false} prefix="+966" />
    <Field label="open" value="5" onChangeText={() => {}} prefix="+966" />
  </>);
  expect(StyleSheet.flatten(screen.getByLabelText('locked').props.style).opacity).toBe(0.5);
  expect(shownOpacity(screen.getByLabelText('locked'))).toBe(0.5);
  expect(shownOpacity(screen.getAllByText('+966')[0])).toBe(0.5);
  expect(shownOpacity(screen.getByLabelText('open'))).toBe(1);
  expect(shownOpacity(screen.getAllByText('+966')[1])).toBe(1);
});

test("a locked Field looks locked whatever the caller's style says (Plan 29)", async () => {
  await render(<Field label="locked" value="5" onChangeText={() => {}} editable={false} style={{ opacity: 1 }} />);
  expect(StyleSheet.flatten(screen.getByLabelText('locked').props.style).opacity).toBe(0.5);
});

test('a disabled Segmented is dimmed as a whole; an enabled one is not (Plan 29)', async () => {
  const options = [{ value: 'a', label: 'أ' }, { value: 'b', label: 'ب' }];
  await render(<>
    <Segmented label="locked" options={options} value="a" onChange={() => {}} disabled />
    <Segmented label="open" options={options} value="a" onChange={() => {}} />
  </>);
  expect(StyleSheet.flatten(screen.getByLabelText('locked').props.style).opacity).toBe(0.5);
  for (const radio of within(screen.getByLabelText('locked')).getAllByRole('radio')) expect(shownOpacity(radio)).toBe(0.5);
  for (const radio of within(screen.getByLabelText('open')).getAllByRole('radio')) expect(shownOpacity(radio)).toBe(1);
});

test('a disabled Button dims by the same amount as a locked field (Plan 29)', async () => {
  await render(<><Button label="off" onPress={() => {}} disabled /><Button label="on" onPress={() => {}} /></>);
  expect(shownOpacity(screen.getByRole('button', { name: 'off' }))).toBe(0.5);
  expect(shownOpacity(screen.getByRole('button', { name: 'on' }))).toBe(1);
});

test("a field's error is its input's accessibility hint", async () => {
  await render(<><Field label="name" value="" onChangeText={() => {}} error="أدخل الاسم" /><Field label="note" value="" onChangeText={() => {}} /></>);
  expect(screen.getByLabelText('name').props.accessibilityHint).toBe('أدخل الاسم');
  expect(screen.getByLabelText('note').props.accessibilityHint).toBeUndefined();
});

test('the error line is a polite live region', async () => {
  await render(<Field label="name" value="" onChangeText={() => {}} error="أدخل الاسم" />);
  expect(screen.getByText('أدخل الاسم').props.accessibilityLiveRegion).toBe('polite');
});

test("a caller's own accessibilityHint wins when there is no error", async () => {
  await render(<Field label="name" value="" onChangeText={() => {}} accessibilityHint="x" />);
  expect(screen.getByLabelText('name').props.accessibilityHint).toBe('x');
});

test('ErrorText shows the text as an alert with a polite live region', async () => {
  await render(<ErrorText text="تعذّر الحفظ" />);
  expect(screen.getByText('تعذّر الحفظ')).toBeTruthy();
  expect(screen.getByRole('alert').props.accessibilityLiveRegion).toBe('polite');
});

test('ErrorText announces on iOS when it appears and when the text changes', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  announce.mockClear(); // the preset already mocks this function, so earlier tests' calls are still on it
  const view = await render(<ErrorText text="أ" />);
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenLastCalledWith('أ');
  await view.rerender(<ErrorText text="أ" />);
  expect(announce).toHaveBeenCalledTimes(1);
  await view.rerender(<ErrorText text="ب" />);
  expect(announce).toHaveBeenCalledTimes(2);
  expect(announce).toHaveBeenLastCalledWith('ب');
  announce.mockRestore();
});

test('ErrorText keeps the small variant', async () => {
  await render(<><ErrorText text="خطأ" variant="small" /><Txt variant="small">عادي</Txt></>);
  const size = (name: string) => StyleSheet.flatten(screen.getByText(name).props.style).fontSize;
  expect(size('خطأ')).toBe(size('عادي'));
});
