import { useQueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { AppError } from '@/lib/errors';
import { bqk } from '@/state/bizQueries';
import { memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { BusinessPage } from './BusinessPage';
import { ReportBusiness } from './ReportBusiness';

const { ids } = SEED;
const fresh = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
const off = () => { const demo = fresh(); return Object.assign(demo, { capabilities: { ...demo.capabilities, businessReports: false } }); };

/** The app already knows which businesses are the person's own (they were loaded for business mode). */
function Knows({ ofIds, children }: { ofIds: string[]; children: ReactNode }) {
  useQueryClient().setQueryData(bqk.mine, ofIds.map((id) => ({ id, nameAr: '', nameEn: '', status: 'approved', role: 'owner', staffId: null, statusNote: '', categorySlug: null })));
  return <>{children}</>;
}

test('a signed-in customer reports a business at the very end of its page: four reasons, one to choose, then send', async () => {
  setMockParams({ id: ids.barber });
  const backend = fresh();
  const spy = jest.spyOn(backend, 'reportBusiness');
  await renderWithProviders(<BusinessPage />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.businessReport.button }));
  expect(await screen.findByText(ar.businessReport.title)).toBeTruthy();
  for (const label of [ar.businessReport.photos, ar.reviews.reason.offensive, ar.reviews.reason.false_info, ar.reviews.reason.other]) {
    expect(screen.getByRole('radio', { name: new RegExp(label) })).toBeTruthy();
  }
  expect(screen.getAllByRole('radio')).toHaveLength(4);
  expect(screen.getByRole('button', { name: ar.reviews.reportSend }).props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByRole('radio', { name: new RegExp(ar.businessReport.photos) }));
  expect(screen.getByRole('radio', { name: new RegExp(ar.businessReport.photos) }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText('✓')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.reportSend }));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(ids.barber, 'photos'));
  expect(await screen.findByText(ar.reviews.reportSent)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.businessReport.button })).toBeNull();
});

test('the button comes after the location, for a venue too', async () => {
  for (const id of [ids.barber, ids.venue]) {
    setMockParams({ id });
    const view = await renderWithProviders(<BusinessPage />, { backend: fresh(), signedIn: true });
    const button = await screen.findByRole('button', { name: ar.businessReport.button });
    const text = JSON.stringify(view.toJSON());
    expect(text.indexOf(ar.business.location)).toBeGreaterThan(-1);
    expect(text.indexOf(ar.business.location)).toBeLessThan(text.indexOf(ar.businessReport.button));
    expect(button).toBeTruthy();
    view.unmount();
  }
});

test('a signed-out customer goes to sign-in and comes back to the business', async () => {
  await renderWithProviders(<ReportBusiness businessId={ids.barber} />, { backend: fresh() });
  await fireEvent.press(await screen.findByRole('button', { name: ar.businessReport.button }));
  expect(mockRouter.push).toHaveBeenCalledWith(`/(auth)/sign-in?returnTo=${encodeURIComponent(`/business/${ids.barber}`)}`);
  expect(screen.queryByText(ar.businessReport.title)).toBeNull();
});

test('cancelling sends nothing and forgets the choice', async () => {
  const backend = fresh();
  const spy = jest.spyOn(backend, 'reportBusiness');
  await renderWithProviders(<ReportBusiness businessId={ids.barber} />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.businessReport.button }));
  await fireEvent.press(screen.getByRole('radio', { name: new RegExp(ar.reviews.reason.other) }));
  await fireEvent.press(screen.getByRole('button', { name: ar.records.cancel }));
  await waitFor(() => expect(screen.queryByText(ar.businessReport.title)).toBeNull());
  expect(spy).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: ar.businessReport.button }));
  expect(screen.getByRole('button', { name: ar.reviews.reportSend }).props.accessibilityState.disabled).toBe(true);
});

test('the owner or staff the app already knows see nothing; others of the same page still do', async () => {
  const mine = await renderWithProviders(<Knows ofIds={[ids.barber]}><ReportBusiness businessId={ids.barber} /></Knows>, { backend: fresh(), signedIn: true });
  expect(screen.queryByRole('button', { name: ar.businessReport.button })).toBeNull();
  mine.unmount();
  await renderWithProviders(<Knows ofIds={[ids.spa]}><ReportBusiness businessId={ids.barber} /></Knows>, { backend: fresh(), signedIn: true });
  expect(await screen.findByRole('button', { name: ar.businessReport.button })).toBeTruthy();
});

test('when the app did not know, the server\'s forbidden is said in words that fit', async () => {
  const backend = fresh();
  jest.spyOn(backend, 'reportBusiness').mockRejectedValue(new AppError('forbidden'));
  await renderWithProviders(<ReportBusiness businessId={ids.barber} />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.businessReport.button }));
  await fireEvent.press(screen.getByRole('radio', { name: new RegExp(ar.reviews.reason.offensive) }));
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.reportSend }));
  expect(await screen.findByText(ar.businessReport.own)).toBeTruthy();
  expect(screen.queryByText(ar.errors.forbidden)).toBeNull();
  expect(screen.getByText(ar.businessReport.title)).toBeTruthy(); // the dialog stays open
});

test('another refusal uses the usual words', async () => {
  const backend = fresh();
  jest.spyOn(backend, 'reportBusiness').mockRejectedValue(new AppError('too_many_reports'));
  await renderWithProviders(<ReportBusiness businessId={ids.barber} />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.businessReport.button }));
  await fireEvent.press(screen.getByRole('radio', { name: new RegExp(ar.reviews.reason.offensive) }));
  await fireEvent.press(screen.getByRole('button', { name: ar.reviews.reportSend }));
  expect(await screen.findByText(ar.errors.too_many_reports)).toBeTruthy();
});

test('in English', async () => {
  const backend = fresh();
  const spy = jest.spyOn(backend, 'reportBusiness');
  await renderWithProviders(<ReportBusiness businessId={ids.barber} />, { backend, signedIn: true, lang: 'en' });
  await fireEvent.press(await screen.findByRole('button', { name: en.businessReport.button }));
  expect(await screen.findByText(en.businessReport.title)).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: new RegExp(en.businessReport.photos) }));
  await fireEvent.press(screen.getByRole('button', { name: en.reviews.reportSend }));
  await waitFor(() => expect(spy).toHaveBeenCalledWith(ids.barber, 'photos'));
  expect(await screen.findByText(en.reviews.reportSent)).toBeTruthy();
});

test('with the gate off the page shows no report button and nothing new is called', async () => {
  setMockParams({ id: ids.barber });
  const backend = off();
  const spy = jest.spyOn(backend, 'reportBusiness');
  await renderWithProviders(<BusinessPage />, { backend, signedIn: true });
  expect(await screen.findByText(ar.business.location)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.businessReport.button })).toBeNull();
  expect(spy).not.toHaveBeenCalled();
});
