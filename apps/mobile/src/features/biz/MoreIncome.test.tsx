import { screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { formatSar } from '@/lib/money';
import { renderAsStaff, renderInBusiness } from '@/test/biz';

import { BizGate } from './BizGate';
import { More } from './More';
import { separateNumbers } from '@/lib/separator';

test('the owner sees this month\'s completed bookings and income', async () => {
  await renderInBusiness(<BizGate><More /></BizGate>);
  const line = separateNumbers(ar.bizClients.monthIncome.replace('{{count}}', '١').replace('{{total}}', formatSar(30, 'ar')), 'ar');
  expect(await screen.findByText(line)).toBeTruthy();
});

test('a team member does not see income', async () => {
  await renderAsStaff(<BizGate><More /></BizGate>);
  await screen.findByText(ar.biz.roleStaff);
  expect(screen.queryByText(/هذا الشهر/)).toBeNull();
});
