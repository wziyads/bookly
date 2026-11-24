import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { Appear, PressableScale, TabIcon } from './motion';

test('a springy press still presses, and a disabled one does not', async () => {
  const onPress = jest.fn();
  await render(<><PressableScale accessibilityLabel="go" onPress={onPress}><Text>go</Text></PressableScale>
    <PressableScale accessibilityLabel="off" disabled onPress={onPress}><Text>off</Text></PressableScale></>);
  await fireEvent.press(screen.getByLabelText('go'));
  await fireEvent.press(screen.getByLabelText('off'));
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('content that fades in is there at once, and tab icons render selected or not', async () => {
  await render(<><Appear index={3}><Text>hello</Text></Appear><TabIcon name="home" color="#0F6B5C" focused /><TabIcon name="person" color="#6B665C" focused={false} /></>);
  expect(screen.getByText('hello')).toBeTruthy();
});
