import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { KeyboardAvoidingView, Platform, StyleSheet, Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { setMockFocused } from '@/test/render';

import { ConfirmDialog } from './ConfirmDialog';

const show = async (props: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) => {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  await render(
    <ConfirmDialog visible title="العنوان" confirmLabel="نعم" cancelLabel="لا" onConfirm={onConfirm} onCancel={onCancel} {...props}>
      {null}
    </ConfirmDialog>,
  );
  return { onConfirm, onCancel };
};

test('shows nothing while hidden', async () => {
  await show({ visible: false });
  expect(screen.queryByText('العنوان')).toBeNull();
});

test('the title is a heading and both buttons work', async () => {
  const { onConfirm, onCancel } = await show();
  expect(await screen.findByRole('header', { name: 'العنوان' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'نعم' }));
  await fireEvent.press(screen.getByRole('button', { name: 'لا' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onCancel).toHaveBeenCalledTimes(1);
});

test('while loading neither button can be pressed', async () => {
  const { onConfirm, onCancel } = await show({ loading: true });
  await fireEvent.press(await screen.findByRole('button', { name: 'نعم' }));
  await fireEvent.press(screen.getByRole('button', { name: 'لا' }));
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onCancel).not.toHaveBeenCalled();
});

test('the dialog moves up with the keyboard, so a text field in it never hides the buttons', async () => {
  await render(<ConfirmDialog visible title="t" confirmLabel="ok" cancelLabel="no" onConfirm={() => {}} onCancel={() => {}} />);
  expect(screen.getByTestId('confirm-dialog-keyboard')).toBeTruthy();
});

test('on Android too: drawn under the system bars, the dialog is no longer shrunk for the keyboard by the system', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  const draw = jest.spyOn(KeyboardAvoidingView.prototype, 'render');
  await render(<ConfirmDialog visible title="t" confirmLabel="ok" cancelLabel="no" onConfirm={() => {}} onCancel={() => {}} />);
  expect((draw.mock.contexts.at(-1) as KeyboardAvoidingView).props.behavior).toBe('padding');
  draw.mockRestore();
  os.restore();
});

test('long content scrolls inside the dialog; the buttons stay outside it, always reachable', async () => {
  await render(<ConfirmDialog visible title="t" confirmLabel="ok" cancelLabel="no" onConfirm={() => {}} onCancel={() => {}}><Text>long</Text></ConfirmDialog>);
  const body = within(screen.getByTestId('confirm-dialog-body'));
  expect(body.getByText('long')).toBeTruthy();
  expect(body.getByText('t')).toBeTruthy();
  expect(body.queryByRole('button', { name: 'ok' })).toBeNull();
});

test('a tall dialog stays clear of the clock and the home bar; a label on two lines is centred', async () => {
  await render(
    <SafeAreaInsetsContext value={{ top: 62, bottom: 34, left: 0, right: 0 }}>
      <ConfirmDialog visible title="t" confirmLabel="ok" cancelLabel="no" onConfirm={() => {}} onCancel={() => {}} />
    </SafeAreaInsetsContext>,
  );
  const around = StyleSheet.flatten(screen.getByTestId('confirm-dialog-scrim').props.style);
  expect(around.paddingTop).toBeGreaterThanOrEqual(62);
  expect(around.paddingBottom).toBeGreaterThanOrEqual(34);
  expect(StyleSheet.flatten(screen.getByText('ok').props.style).textAlign).toBe('center');
});

test('steps aside while another page is in front (a notification opened it), and is back on return', async () => {
  await show();
  await act(async () => setMockFocused(false));
  expect(screen.queryByText('العنوان')).toBeNull();
  await act(async () => setMockFocused(true));
  expect(screen.getByText('العنوان')).toBeTruthy();
});
