import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { AppError } from '@/lib/errors';
import { memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { ReportBusiness } from '../business/ReportBusiness';
import { AdminBusinessDetail } from './AdminBusinessDetail';
import { AdminHome } from './AdminHome';

// Plan 56: the admin sees the reported businesses, decides, and can look at the page as customers do. The sample data has one open
// report, of the spa, for the reason "photos".
const { ids } = SEED;
const spa = SEED.BUSINESSES.find((b) => b.id === ids.spa)!;
const barber = SEED.BUSINESSES.find((b) => b.id === ids.barber)!;
const fresh = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
const off = () => { const demo = fresh(); return Object.assign(demo, { capabilities: { ...demo.capabilities, businessReports: false } }); };
const line = `${ar.reviews.reportsLine.replace('{{count}}', '١')}، ${ar.businessReport.photos}`;

describe('the admin home', () => {
  test('above the status tabs: the heading and a row per reported business, with the number and the reasons; the row opens the business', async () => {
    const backend = fresh();
    await backend.verifyCode('+966500000001', '123456');
    await backend.reportBusiness(ids.barber, 'false_info');
    await backend.reportBusiness(ids.barber, 'offensive'); // the same person again: still one report
    await renderWithProviders(<AdminHome />, { backend, signedIn: true });
    expect(await screen.findByText(ar.businessReport.adminHeading)).toBeTruthy();
    const row = screen.getByRole('button', { name: new RegExp(spa.nameAr) });
    expect(within(row).getByText(line)).toBeTruthy();
    expect(screen.getByRole('button', { name: new RegExp(`${barber.nameAr}.*${ar.reviews.reason.false_info}`) })).toBeTruthy();
    const text = JSON.stringify(screen.toJSON());
    expect(text.indexOf(ar.businessReport.adminHeading)).toBeLessThan(text.indexOf('"radiogroup"'));
    await fireEvent.press(row);
    expect(mockRouter.push).toHaveBeenCalledWith(`/admin/business/${ids.spa}`);
  });

  test('with no open report there is no heading', async () => {
    const backend = fresh();
    await backend.verifyCode('+966500000001', '123456');
    await backend.admin.keepBusiness(ids.spa);
    await renderWithProviders(<AdminHome />, { backend, signedIn: true });
    expect(await screen.findByText(ar.admin.reference)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(ar.businessReport.adminHeading)).toBeNull());
  });

  test('in English', async () => {
    await renderWithProviders(<AdminHome />, { signedIn: true, lang: 'en' });
    expect(await screen.findByText(en.businessReport.adminHeading)).toBeTruthy();
    expect(screen.getByText(`${en.reviews.reportsLine.replace('{{count}}', '1')} · ${en.businessReport.photos}`)).toBeTruthy();
  });

  test('with the gate off: no heading, and the reports are never asked for', async () => {
    const backend = off();
    const spy = jest.spyOn(backend.admin, 'listBusinessReports');
    await renderWithProviders(<AdminHome />, { backend, signedIn: true });
    expect(await screen.findByText(ar.admin.reference)).toBeTruthy();
    expect(screen.queryByText(ar.businessReport.adminHeading)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('the admin business', () => {
  test('a reported business shows a card with the number and the reasons; keeping it clears the card', async () => {
    setMockParams({ id: ids.spa });
    const backend = fresh();
    const spy = jest.spyOn(backend.admin, 'keepBusiness');
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    expect(await screen.findByText(line)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar.businessReport.keep }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(ids.spa));
    await waitFor(() => expect(screen.queryByText(line)).toBeNull());
    expect(screen.queryByRole('button', { name: ar.businessReport.keep })).toBeNull();
    expect(await backend.admin.listBusinessReports()).toEqual([]);
    expect((await backend.admin.listBusinesses('approved')).some((b) => b.id === ids.spa)).toBe(true); // nothing else changed
  });

  test('suspending clears the card', async () => {
    setMockParams({ id: ids.spa });
    const backend = fresh();
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    expect(await screen.findByText(line)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar.admin.suspend }));
    await fireEvent.changeText(screen.getByLabelText(ar.admin.reason), 'صور غير لائقة');
    await fireEvent.press(screen.getByRole('button', { name: ar.admin.suspendConfirm }));
    await waitFor(() => expect(screen.queryByText(line)).toBeNull());
    expect(await backend.admin.listBusinessReports()).toEqual([]);
  });

  test('an approved business always has a button to its page as customers see it; a business with no report has no card', async () => {
    setMockParams({ id: ids.barber });
    await renderWithProviders(<AdminBusinessDetail />, { signedIn: true });
    await fireEvent.press(await screen.findByRole('button', { name: ar.businessReport.openPage }));
    expect(mockRouter.push).toHaveBeenCalledWith(`/business/${ids.barber}`);
    expect(screen.queryByRole('button', { name: ar.businessReport.keep })).toBeNull();
  });

  test('a business that is not approved has no page button', async () => {
    const backend = fresh();
    await backend.verifyCode('+966500000001', '123456');
    await backend.admin.setBusinessStatus(ids.barber, 'suspended', 'فحص');
    setMockParams({ id: ids.barber });
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    expect(await screen.findByRole('button', { name: ar.admin.reinstate })).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar.businessReport.openPage })).toBeNull();
  });

  test('a refusal to keep shows under the buttons', async () => {
    setMockParams({ id: ids.spa });
    const backend = fresh();
    jest.spyOn(backend.admin, 'keepBusiness').mockRejectedValue(new AppError('not_found'));
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    await fireEvent.press(await screen.findByRole('button', { name: ar.businessReport.keep }));
    expect(await screen.findByText(ar.admin.notFound)).toBeTruthy();
  });

  test('in English', async () => {
    setMockParams({ id: ids.spa });
    await renderWithProviders(<AdminBusinessDetail />, { signedIn: true, lang: 'en' });
    expect(await screen.findByRole('button', { name: en.businessReport.keep })).toBeTruthy();
    expect(screen.getByRole('button', { name: en.businessReport.openPage })).toBeTruthy();
  });

  test('with the gate off: no card, no page button, and nothing new is asked', async () => {
    setMockParams({ id: ids.spa });
    const backend = off();
    const list = jest.spyOn(backend.admin, 'listBusinessReports');
    const keep = jest.spyOn(backend.admin, 'keepBusiness');
    await renderWithProviders(<AdminBusinessDetail />, { backend, signedIn: true });
    expect(await screen.findByRole('button', { name: ar.admin.suspend })).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar.businessReport.keep })).toBeNull();
    expect(screen.queryByRole('button', { name: ar.businessReport.openPage })).toBeNull();
    expect(list).not.toHaveBeenCalled();
    expect(keep).not.toHaveBeenCalled();
  });
});

test('at the largest text size the reported row and the reasons wrap instead of being cut', async () => {
  Dimensions.set({ window: { ...Dimensions.get('window'), fontScale: 3.1 } });
  try {
    const home = await renderWithProviders(<AdminHome />, { signedIn: true });
    const row = await screen.findByRole('button', { name: new RegExp(spa.nameAr) });
    for (const text of [within(row).getByText(spa.nameAr), within(row).getByText(line)]) expect(text.props.numberOfLines).toBeUndefined();
    home.unmount();
    setMockParams({ id: ids.barber });
    await renderWithProviders(<ReportBusiness businessId={ids.barber} />, { signedIn: true });
    await fireEvent.press(await screen.findByRole('button', { name: ar.businessReport.button }));
    const label = screen.getByText(ar.businessReport.photos);
    expect(label.props.numberOfLines).toBeUndefined();
    expect(StyleSheet.flatten(label.props.style).flexShrink).toBe(1);
    expect(StyleSheet.flatten(screen.getByRole('radio', { name: new RegExp(ar.businessReport.photos) }).props.style).minHeight).toBeGreaterThanOrEqual(44);
  } finally {
    Dimensions.set({ window: { ...Dimensions.get('window'), fontScale: 1 } });
  }
});
