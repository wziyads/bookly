import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Toggle } from './Toggle';

test('the switch is level with its label: React Native puts a switch at the top of its row unless told otherwise', async () => {
  await render(<Toggle label="خدمات" value onChange={() => {}} />);
  expect(StyleSheet.flatten(screen.getByRole('switch').props.style).alignSelf).toBe('center');
});

test('the label turns the switch too, so the whole row can be tapped and not only the small switch', async () => {
  const onChange = jest.fn();
  await render(<Toggle label="خدمات" value={false} onChange={onChange} />);
  await fireEvent.press(screen.getByText('خدمات'));
  expect(onChange).toHaveBeenCalledWith(true);
});

test('a disabled switch does not turn from its label either', async () => {
  const onChange = jest.fn();
  await render(<Toggle label="خدمات" value onChange={onChange} disabled />);
  await fireEvent.press(screen.getByText('خدمات'));
  expect(onChange).not.toHaveBeenCalled();
});

test('a screen reader still finds one switch, named by its label, and the label is no extra button', async () => {
  await render(<Toggle label="خدمات" value onChange={() => {}} />);
  expect(screen.getAllByRole('switch')).toHaveLength(1);
  expect(screen.getByRole('switch', { name: 'خدمات' })).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

test('a switch given its own spoken name is read by that name, and its label still turns it', async () => {
  const onChange = jest.fn();
  await render(<Toggle label="عدد" a11yLabel="عدد الأشخاص في الحجز" value={false} onChange={onChange} />);
  expect(screen.getByRole('switch', { name: 'عدد الأشخاص في الحجز' })).toBeTruthy();
  await fireEvent.press(screen.getByText('عدد'));
  expect(onChange).toHaveBeenCalledWith(true);
});
