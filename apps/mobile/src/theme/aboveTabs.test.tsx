import { render, screen } from '@testing-library/react-native';

import { AboveTabs, Screen, Txt } from './ui';

test('a screen keeps clear of the phone\'s bottom bar, except above the tabs: the tab bar already does', async () => {
  const edges = () => screen.toJSON()!.props.edges;
  await render(<Screen><Txt>x</Txt></Screen>);
  expect(edges()).toMatchObject({ top: 'additive', bottom: 'additive' });
  await render(<AboveTabs value><Screen><Txt>x</Txt></Screen></AboveTabs>);
  expect(edges()).toMatchObject({ top: 'additive', bottom: 'off' });
});
