import { screen } from '@testing-library/react-native';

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
