import { fireEvent, screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { businessSetup } from '@/test/biz';
import { expectNoAutocorrect, setMockParams } from '@/test/render';

import { BizGate } from '../BizGate';
import { RoomEditor } from './RoomEditor';

test("a room's name is not autocorrected", async () => {
  const { render } = await businessSetup();
  setMockParams({ id: 'new' });
  await render(<BizGate><RoomEditor /></BizGate>);
  expectNoAutocorrect(await screen.findByLabelText(ar.bizEd.roomName));
});

test("the name's error goes as soon as the name is changed", async () => {
  const { render } = await businessSetup();
  setMockParams({ id: 'new' });
  await render(<BizGate><RoomEditor /></BizGate>);
  await screen.findByLabelText(ar.bizEd.roomName);
  await fireEvent.press(screen.getByRole('button', { name: ar.bizEd.save }));
  expect(await screen.findByText(ar.errors.name_required)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(ar.bizEd.roomName), 'غرفة');
  expect(screen.queryByText(ar.errors.name_required)).toBeNull();
});
