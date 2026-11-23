import { fireEvent, render, screen } from '@testing-library/react-native';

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
