import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { renderInBusiness } from '@/test/biz';
import { expectNoAutocorrect, mockRouter } from '@/test/render';

import { BizGate } from '../BizGate';
import { WalkIn } from './WalkIn';

const DAY = ['2026-11-21T21:00:00.000Z', '2026-11-22T21:00:00.000Z'] as const;

test('one tap adds one walk-in, now, with the first service and someone who does it', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><WalkIn /></BizGate>);
  const add = await screen.findByRole('button', { name: ar.bizCal.addWalkIn });
  const before = (await backend.biz.bookings(businessId, ...DAY)).length;
  await act(async () => {
    fireEvent.press(add);
    fireEvent.press(add);
  });
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  const after = await backend.biz.bookings(businessId, ...DAY);
  expect(after.length).toBe(before + 1);
  const added = after.find((b) => b.source === 'walk_in' && b.start === '2026-11-22T06:00:00.000Z')!;
  expect(added.serviceNameAr).toBe('قص شعر');
});

test('a busy time says so and adds nothing', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><WalkIn /></BizGate>);
  await screen.findByRole('button', { name: ar.bizCal.addWalkIn });
  // the first team member has a booking at 09:30 (30 minutes after now)
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.inMinutes.replace('{{n}}', '٣٠') }));
  const before = (await backend.biz.bookings(businessId, ...DAY)).length;
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.addWalkIn }));
  expect(await screen.findByText(ar.bizCal.walkInBusy)).toBeTruthy();
  expect((await backend.biz.bookings(businessId, ...DAY)).length).toBe(before);
});

test('name and phone are optional, and the phone accepts Arabic digits', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><WalkIn /></BizGate>);
  await screen.findByRole('button', { name: ar.bizCal.addWalkIn });
  await fireEvent.changeText(screen.getByLabelText(ar.bizCal.walkInName), 'ماجد');
  await fireEvent.changeText(screen.getByLabelText(ar.bizCal.walkInPhone), '٠٥٥١٢٣٤٥٦٧');
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.addWalkIn }));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  const added = (await backend.biz.bookings(businessId, ...DAY)).find((b) => b.personName === 'ماجد')!;
  expect(added.personPhone).toBe('+966551234567');
});

// Plan 31: the server takes «+9665…» only; the phone is written as the customer screens write it before it is sent.
test('a phone typed as «+966 05…» is sent as +9665…, and one that is not a Saudi mobile is stopped with the usual message', async () => {
  const { backend } = await renderInBusiness(<BizGate><WalkIn /></BizGate>);
  const add = jest.spyOn(backend.biz, 'addWalkIn');
  await screen.findByRole('button', { name: ar.bizCal.addWalkIn });
  await fireEvent.changeText(screen.getByLabelText(ar.bizCal.walkInPhone), '12345');
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.addWalkIn }));
  expect(await screen.findByText(ar.errors.invalid_phone)).toBeTruthy();
  expect(add).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByLabelText(ar.bizCal.walkInPhone), '+966 0551234567');
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.addWalkIn }));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(add).toHaveBeenCalledTimes(1);
  expect(add.mock.calls[0][0]).toMatchObject({ phone: '+966551234567' });
});

test("the walk-in's name is not autocorrected", async () => {
  await renderInBusiness(<BizGate><WalkIn /></BizGate>);
  await screen.findByRole('button', { name: ar.bizCal.addWalkIn });
  expectNoAutocorrect(screen.getByLabelText(ar.bizCal.walkInName));
});

describe('a walk-in at a clinic is priced by size', () => {
  const CLINIC = { nameAr: 'عيادة التجربة', nameEn: 'Trial Clinic', categorySlug: 'pet_clinic', serves: 'both' as const, vetLicence: 'VET-2024/118' };
  // nosemgrep: detect-non-literal-regexp -- built from our own fixed copy, not from input
  const sizeChip = (size: 'small' | 'medium' | 'large') => screen.getByRole('button', { name: new RegExp(ar.pets.sizeOf[size]) });

  test('Save waits for a size, the chips show the prices, and the chosen size is sent', async () => {
    const { backend } = await renderInBusiness(<BizGate><WalkIn /></BizGate>, { input: CLINIC });
    const add = jest.spyOn(backend.biz, 'addWalkIn');
    await fireEvent.press(await screen.findByRole('button', { name: 'تجميل واستحمام' }));
    expect(screen.getByRole('button', { name: `${ar.pets.sizeOf.small} · ٨٠ ر.س` })).toBeTruthy();
    expect(screen.getByRole('button', { name: `${ar.pets.sizeOf.medium} · ١٢٠ ر.س` })).toBeTruthy();
    expect(screen.getByRole('button', { name: `${ar.pets.sizeOf.large} · ١٨٠ ر.س` })).toBeTruthy();
    const save = screen.getByRole('button', { name: ar.bizCal.addWalkIn });
    expect(save.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(sizeChip('large'));
    expect(screen.getByRole('button', { name: ar.bizCal.addWalkIn }).props.accessibilityState.disabled).toBeFalsy();
    await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.addWalkIn }));
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ size: 'large' })));
  });

  test('pressing the chosen service again keeps the size', async () => {
    const { backend } = await renderInBusiness(<BizGate><WalkIn /></BizGate>, { input: CLINIC });
    const add = jest.spyOn(backend.biz, 'addWalkIn');
    await fireEvent.press(await screen.findByRole('button', { name: 'تجميل واستحمام' }));
    await fireEvent.press(sizeChip('large'));
    await fireEvent.press(screen.getByRole('button', { name: 'تجميل واستحمام' }));
    expect(sizeChip('large').props.accessibilityState.selected).toBe(true);
    expect(screen.getByRole('button', { name: ar.bizCal.addWalkIn }).props.accessibilityState.disabled).toBeFalsy();
    await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.addWalkIn }));
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ size: 'large' })));
  });

  test('a service without size prices shows no chips and sends no size', async () => {
    const { backend } = await renderInBusiness(<BizGate><WalkIn /></BizGate>, { input: CLINIC });
    const add = jest.spyOn(backend.biz, 'addWalkIn');
    await fireEvent.press(await screen.findByRole('button', { name: 'تجميل واستحمام' }));
    await fireEvent.press(sizeChip('small'));
    await fireEvent.press(screen.getByRole('button', { name: 'كشف عام' }));
    expect(screen.queryByRole('button', { name: new RegExp(ar.pets.sizeOf.small) })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.addWalkIn }));
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(add.mock.calls[0][0]).not.toHaveProperty('size');
  });
});
