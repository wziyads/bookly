import { fireEvent, screen, within } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import type { BusinessDetail } from '@/data/types';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { mockRouter, renderWithProviders, setMockParams } from '@/test/render';
import { useStatusBarOptions } from '@/theme/LightStatusBar';

import { BusinessPage } from './BusinessPage';

const { ids } = SEED;
const MEN_SERVICE = 'مساج استرخاء للرجال';
const WOMEN_SERVICE = 'مساج استرخاء للنساء';
const MAN = 'سعد القحطاني';
const WOMAN = 'نورة الدوسري';

/** The demo backend, with the business returned by getBusiness adjusted. */
function backendWith(id: string, patch: (b: BusinessDetail) => BusinessDetail) {
  const backend = createDemoBackend();
  const original = backend.getBusiness.bind(backend);
  jest.spyOn(backend, 'getBusiness').mockImplementation(async (x) => patch(await original(x)));
  return backend;
}
const shift = (weekday: number, start: string, end: string, schedule: 'regular' | 'ramadan' = 'regular') => ({ weekday, start, end, schedule });
const everyDay = (start: string, end: string) => [0, 1, 2, 3, 4, 5, 6].map((d) => shift(d, start, end));

beforeEach(() => { jest.restoreAllMocks(); });

test('women section: no men service or male staff; switching to men shows them', async () => {
  setMockParams({ id: ids.spa });
  await renderWithProviders(<BusinessPage />);
  await fireEvent.press(await screen.findByRole('radio', { name: ar.gender.women }));
  expect(screen.getByText(WOMEN_SERVICE)).toBeTruthy();
  expect(screen.getByText(WOMAN)).toBeTruthy();
  expect(screen.queryByText(MEN_SERVICE)).toBeNull();
  expect(screen.queryByText(MAN)).toBeNull();

  await fireEvent.press(screen.getByRole('radio', { name: ar.gender.men }));
  expect(screen.getByText(MEN_SERVICE)).toBeTruthy();
  expect(screen.getByText(MAN)).toBeTruthy();
  expect(screen.queryByText(WOMEN_SERVICE)).toBeNull();
  expect(screen.queryByText(WOMAN)).toBeNull();
});

test('staff are listed under the section they work in, not by their own gender', async () => {
  setMockParams({ id: ids.spa });
  const backend = backendWith(ids.spa, (b) => ({
    ...b,
    staff: [...b.staff, { id: 'w-in-men', sectionId: ids.spaMenSection, sectionGender: 'male', name: 'هند السبيعي', title: 'مدلكة', titleEn: '', gender: 'female', photoPath: null, serviceIds: [] }],
  }));
  await renderWithProviders(<BusinessPage />, { backend });
  await fireEvent.press(await screen.findByRole('radio', { name: ar.gender.men }));
  expect(screen.getByText('هند السبيعي')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: ar.gender.women }));
  expect(screen.queryByText('هند السبيعي')).toBeNull();
});

test('the section starts from the browse gender', async () => {
  setMockParams({ id: ids.spa });
  await renderWithProviders(<BusinessPage />, { signedIn: true, profile: { fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' } });
  expect(await screen.findByText(WOMEN_SERVICE)).toBeTruthy();
  expect(screen.queryByText(MEN_SERVICE)).toBeNull();
});

test('a business serving one gender has no switch and shows its own section', async () => {
  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />, { signedIn: true, profile: { fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' } });
  expect(await screen.findByText('قص شعر')).toBeTruthy();
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.getByText('خالد العتيبي')).toBeTruthy();
});

test('header content: name, category, district, serves in words, description, address', async () => {
  setMockParams({ id: ids.spa });
  await renderWithProviders(<BusinessPage />);
  expect(await screen.findByText('سبا الواحة')).toBeTruthy();
  // The category and city arrive from their own queries, after the business itself.
  expect(await screen.findByText('سبا')).toBeTruthy();
  expect(await screen.findByText('بريدة')).toBeTruthy();
  expect(screen.getByText(/حي النخيل/)).toBeTruthy();
  expect(screen.getByText(ar.serves.both)).toBeTruthy();
  expect(screen.getByText('سبا للرجال والنساء في قسمين منفصلين، مع جلسات مساج للاسترخاء.')).toBeTruthy();
  expect(screen.getByText('طريق الأمير سلطان، بريدة')).toBeTruthy();
});

test('service row: duration, price with VAT label and same-gender note', async () => {
  setMockParams({ id: ids.spa });
  await renderWithProviders(<BusinessPage />);
  await fireEvent.press(await screen.findByRole('radio', { name: ar.gender.women }));
  expect(screen.getByText('٦٠ دقيقة')).toBeTruthy();
  expect(screen.getByText('٢٠٠ ر.س')).toBeTruthy();
  expect(screen.getByText(ar.business.vat)).toBeTruthy();
  expect(screen.getByText(ar.business.sameGender)).toBeTruthy();
});

test('a service without the same-gender rule shows no such note', async () => {
  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />);
  await screen.findByText('قص شعر');
  expect(screen.queryByText(ar.business.sameGender)).toBeNull();
});

test('staff without a photo path render no photo element; with a path they render the placeholder', async () => {
  setMockParams({ id: ids.barber });
  const backend = backendWith(ids.barber, (b) => ({
    ...b,
    staff: b.staff.map((s) => (s.id === ids.barberStaff2 ? { ...s, photoPath: 'staff/محمد.jpg' } : s)),
  }));
  await renderWithProviders(<BusinessPage />, { backend });
  await screen.findByText('خالد العتيبي');
  expect(screen.getAllByTestId('staff-photo')).toHaveLength(1);
});

test('no staff has a photo element when every photoPath is null', async () => {
  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />);
  await screen.findByText('خالد العتيبي');
  expect(screen.queryByTestId('staff-photo')).toBeNull();
  expect(screen.queryByRole('image')).toBeNull();
});

test('prayer note shows the minutes in Arabic digits, and is absent when not closing for prayer', async () => {
  setMockParams({ id: ids.barber });
  const closes = backendWith(ids.barber, (b) => ({ ...b, closesForPrayer: true, prayerMinutes: 30 }));
  const first = await renderWithProviders(<BusinessPage />, { backend: closes });
  expect(await screen.findByText(ar.business.prayer.replace('{{n}}', '٣٠'))).toBeTruthy();
  await first.unmount();

  const never = backendWith(ids.barber, (b) => ({ ...b, closesForPrayer: false, prayerMinutes: 30 }));
  await renderWithProviders(<BusinessPage />, { backend: never });
  await screen.findByText('صالون الأناقة للرجال');
  expect(screen.queryByText(/يغلق للصلاة/)).toBeNull();
});

test('a day without shifts reads closed', async () => {
  setMockParams({ id: ids.barber });
  const backend = backendWith(ids.barber, (b) => ({ ...b, shifts: everyDay('09:00', '23:00').filter((s) => s.weekday !== 5) }));
  await renderWithProviders(<BusinessPage />, { backend });
  const friday = await screen.findByTestId('hours-row-5');
  expect(within(friday).getByText(ar.business.closed)).toBeTruthy();
  expect(screen.getAllByText(ar.business.closed)).toHaveLength(1);
  expect(within(screen.getByTestId('hours-row-1')).getByText('٩:٠٠ ص – ١١:٠٠ م')).toBeTruthy();
});

test('today is marked from the Riyadh weekday', async () => {
  setMockParams({ id: ids.barber });
  // 23:00 UTC Saturday is Sunday 02:00 in Riyadh (still Saturday in New York)
  await renderWithProviders(<BusinessPage />, { now: () => new Date('2026-11-21T23:00:00Z') });
  const sunday = await screen.findByTestId('hours-row-0');
  expect(within(sunday).getByText(ar.business.today)).toBeTruthy();
  expect(screen.getAllByText(ar.business.today)).toHaveLength(1);
});

test('a range ending after midnight says so', async () => {
  setMockParams({ id: ids.barber });
  const backend = backendWith(ids.barber, (b) => ({ ...b, shifts: everyDay('16:00', '01:00') }));
  await renderWithProviders(<BusinessPage />, { backend });
  const row = await screen.findByTestId('hours-row-1');
  expect(within(row).getByText('٤:٠٠ م – ١:٠٠ ص')).toBeTruthy();
  expect(within(row).getByText(ar.business.pastMidnight)).toBeTruthy();
});

test('Ramadan note appears only when a shift is a Ramadan shift, and Ramadan shifts are not in the weekly table', async () => {
  setMockParams({ id: ids.barber });
  const backend = backendWith(ids.barber, (b) => ({ ...b, shifts: [...everyDay('09:00', '23:00'), shift(1, '20:00', '02:00', 'ramadan')] }));
  const first = await renderWithProviders(<BusinessPage />, { backend });
  expect(await screen.findByText(ar.business.ramadan)).toBeTruthy();
  expect(within(screen.getByTestId('hours-row-1')).queryByText(ar.business.pastMidnight)).toBeNull();
  await first.unmount();

  await renderWithProviders(<BusinessPage />);
  await screen.findByText('صالون الأناقة للرجال');
  expect(screen.queryByText(ar.business.ramadan)).toBeNull();
});

test('hours use 12-hour English output in English', async () => {
  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />, { lang: 'en' });
  expect(await screen.findAllByText('9:00 AM – 11:00 PM')).toHaveLength(7);
  expect(screen.getAllByText(en.business.weekday[0])).toHaveLength(1);
});

test('Book navigates to the booking flow for that service', async () => {
  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />);
  await fireEvent.press(await screen.findByRole('button', { name: ar.business.bookService.replace('{{name}}', 'تحديد وتشذيب اللحية') }));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/book/[serviceId]',
    params: { serviceId: ids.barberBeard, businessId: ids.barber },
  });
});

test('Call opens tel: with the business phone, Open in maps opens the maps URL', async () => {
  setMockParams({ id: ids.spa });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await renderWithProviders(<BusinessPage />);
  await fireEvent.press(await screen.findByRole('button', { name: ar.business.call }));
  expect(open).toHaveBeenLastCalledWith('tel:+966551110002');
  await fireEvent.press(screen.getByRole('button', { name: ar.business.openMaps }));
  expect(open).toHaveBeenLastCalledWith(`https://maps.apple.com/?ll=26.338,43.99&q=${encodeURIComponent('سبا الواحة')}`);
});

test('no Call and no map button without a phone or coordinates', async () => {
  setMockParams({ id: ids.spa });
  const backend = backendWith(ids.spa, (b) => ({ ...b, phone: null, lat: null, lng: null }));
  await renderWithProviders(<BusinessPage />, { backend });
  await screen.findByText('سبا الواحة');
  expect(screen.queryByRole('button', { name: ar.business.call })).toBeNull();
  expect(screen.queryByRole('button', { name: ar.business.openMaps })).toBeNull();
});

test('an unknown id shows the not-available state with a way back to Home', async () => {
  setMockParams({ id: 'b99999999999' });
  await renderWithProviders(<BusinessPage />);
  expect(await screen.findByText(ar.business.notFoundTitle)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.business.backHome }));
  expect(mockRouter.replace).toHaveBeenCalledWith('/');
});

test('other failures show a translated error with retry', async () => {
  setMockParams({ id: ids.barber });
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'getBusiness').mockRejectedValueOnce(new TypeError('Network request failed'));
  await renderWithProviders(<BusinessPage />, { backend });
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.common.retry }));
  expect(await screen.findByText('صالون الأناقة للرجال')).toBeTruthy();
  expect(spy).toHaveBeenCalledTimes(2);
});

const FEMALE = { fullName: 'سارة', gender: 'female' as const, consentedAt: '2026-11-01T00:00:00Z' };

test('header shows the city name after the district', async () => {
  setMockParams({ id: ids.spa });
  const backend = backendWith(ids.spa, (b) => ({ ...b, address: 'عنوان بلا اسم المدينة' }));
  await renderWithProviders(<BusinessPage />, { backend });
  expect(await screen.findByText('بريدة')).toBeTruthy();
});

test('a section with staff but no services still lists its staff', async () => {
  setMockParams({ id: ids.spa });
  const backend = backendWith(ids.spa, (b) => ({ ...b, services: b.services.filter((s) => s.gender === 'male') }));
  await renderWithProviders(<BusinessPage />, { backend, signedIn: true, profile: FEMALE });
  expect(await screen.findByText(ar.business.noServices)).toBeTruthy();
  expect(screen.getByText(WOMAN)).toBeTruthy();
  expect(screen.queryByText(MAN)).toBeNull();
});

test('serving both with no browse gender asks for a section, shows nothing, and picking saves the choice', async () => {
  setMockParams({ id: ids.spa });
  await renderWithProviders(<BusinessPage />);
  expect(await screen.findByText(ar.business.pickSection)).toBeTruthy();
  expect(screen.getAllByRole('radio').every((r) => r.props.accessibilityState?.selected !== true)).toBe(true);
  expect(screen.queryByText(MEN_SERVICE)).toBeNull();
  expect(screen.queryByText(WOMEN_SERVICE)).toBeNull();
  expect(screen.queryByText(MAN)).toBeNull();
  expect(screen.queryByText(WOMAN)).toBeNull();
  expect(screen.getByLabelText(ar.business.section)).toBeTruthy();

  await fireEvent.press(screen.getByRole('radio', { name: ar.gender.women }));
  expect(screen.getByText(WOMEN_SERVICE)).toBeTruthy();
  expect(screen.queryByText(MEN_SERVICE)).toBeNull();
  expect(screen.queryByText(ar.business.pickSection)).toBeNull();
  const saved = JSON.parse((await AsyncStorage.getItem('browse')) ?? '{}');
  expect(saved.gender).toBe('female');
});

test('Back goes back when it can, otherwise to Home', async () => {
  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />);
  await fireEvent.press(await screen.findByRole('button', { name: ar.business.back }));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  mockRouter.canGoBack.mockReturnValue(false);
  await fireEvent.press(screen.getByRole('button', { name: ar.business.back }));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(mockRouter.replace).toHaveBeenCalledWith('/');
});

test('a link that cannot be opened shows a translated message', async () => {
  setMockParams({ id: ids.barber });
  jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no app'));
  await renderWithProviders(<BusinessPage />);
  expect(screen.queryByText(ar.business.linkFailed)).toBeNull();
  await fireEvent.press(await screen.findByRole('button', { name: ar.business.call }));
  expect(await screen.findByText(ar.business.linkFailed)).toBeTruthy();
});

test('only the business phone is shown as a number: no tel-style text on screen', async () => {
  setMockParams({ id: ids.spa });
  await renderWithProviders(<BusinessPage />);
  await screen.findByText('سبا الواحة');
  expect(screen.queryByText(/\+?966|05\d{8}/)).toBeNull();
});

test('names and section titles are headings', async () => {
  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />);
  expect(await screen.findByRole('header', { name: 'صالون الأناقة للرجال' })).toBeTruthy();
  expect(screen.getByRole('header', { name: ar.business.hours })).toBeTruthy();
});

test('a range ending exactly at midnight is marked as past midnight', async () => {
  setMockParams({ id: ids.barber });
  const backend = backendWith(ids.barber, (b) => ({ ...b, shifts: everyDay('18:00', '00:00') }));
  await renderWithProviders(<BusinessPage />, { backend });
  const row = await screen.findByTestId('hours-row-2');
  expect(within(row).getByText('٦:٠٠ م – ١٢:٠٠ ص')).toBeTruthy();
  expect(within(row).getByText(ar.business.pastMidnight)).toBeTruthy();
});

test('without photos the page opens on the green pattern cover with the category icon', async () => {
  setMockParams({ id: ids.spa });
  await renderWithProviders(<BusinessPage />);
  expect(await screen.findByTestId('cover-pattern')).toBeTruthy();
  expect(screen.getByTestId('cover-icon-leaf')).toBeTruthy();
  expect(screen.getByRole('button', { name: ar.business.back })).toBeTruthy();
});

test('reviews: the average, the count, the latest reviews and the business reply', async () => {
  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />);
  expect(await screen.findByText(`★ ٤٫٥، ${ar.reviews.count.two}`)).toBeTruthy();
  expect(screen.getByText('قصة ممتازة وتعامل راقٍ، والمكان نظيف.')).toBeTruthy();
  expect(screen.getByText('شكرًا لزيارتك يا خالد، ننتظرك دائمًا.')).toBeTruthy();
  expect(screen.getAllByText(ar.reviews.reply).length).toBeGreaterThan(0);
});

test('reviews: no "no reviews yet" while the reviews are pending', async () => {
  setMockParams({ id: ids.spa });
  const backend = createDemoBackend();
  jest.spyOn(backend, 'businessReviews').mockReturnValue(new Promise(() => {}));
  jest.spyOn(backend, 'reviewSummaries').mockResolvedValue({});
  await renderWithProviders(<BusinessPage />, { backend });
  await screen.findByTestId('cover-pattern');
  expect(screen.queryByText(ar.reviews.none)).toBeNull();
});

test('reviews: no "no reviews yet" while the summary is pending', async () => {
  setMockParams({ id: ids.spa });
  const backend = createDemoBackend();
  jest.spyOn(backend, 'businessReviews').mockResolvedValue([]);
  jest.spyOn(backend, 'reviewSummaries').mockReturnValue(new Promise(() => {}));
  await renderWithProviders(<BusinessPage />, { backend });
  await screen.findByTestId('cover-pattern');
  expect(screen.queryByText(ar.reviews.none)).toBeNull();
});

test('reviews: "no reviews yet" once both have loaded with nothing', async () => {
  setMockParams({ id: ids.spa });
  const backend = createDemoBackend();
  jest.spyOn(backend, 'businessReviews').mockResolvedValue([]);
  jest.spyOn(backend, 'reviewSummaries').mockResolvedValue({});
  await renderWithProviders(<BusinessPage />, { backend });
  expect(await screen.findByText(ar.reviews.none)).toBeTruthy();
});

test('a business that takes groups offers booking for a group; one that does not, does not', async () => {
  setMockParams({ id: ids.events });
  const first = await renderWithProviders(<BusinessPage />);
  await fireEvent.press(await screen.findByRole('button', { name: ar.business.bookGroup }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/group/[businessId]', params: { businessId: ids.events } });
  expect(screen.getByText(ar.business.bookGroupHint)).toBeTruthy();
  await first.unmount();

  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />);
  await screen.findByText(ar.business.services);
  expect(screen.queryByRole('button', { name: ar.business.bookGroup })).toBeNull();
});

test('a pet clinic lists every service and its team without a section choice; size prices show «من» and each size', async () => {
  setMockParams({ id: ids.petClinic });
  await renderWithProviders(<BusinessPage />);
  expect(await screen.findByText('كشف عام')).toBeTruthy();
  expect(screen.getByText('تجميل واستحمام')).toBeTruthy();
  expect(screen.queryByText(ar.business.pickSection)).toBeNull();
  expect(screen.queryByRole('radio', { name: ar.gender.men })).toBeNull();
  expect(screen.queryByText(ar.serves.both)).toBeNull();
  expect(screen.getByText('من ٨٠ ر.س')).toBeTruthy();
  expect(screen.getByText('صغير ٨٠ ر.س · متوسط ١٢٠ ر.س · كبير ١٨٠ ر.س')).toBeTruthy();
  expect(screen.getByText('١٢٠ ر.س')).toBeTruthy();
  expect(screen.getByText('د. فهد السبيعي')).toBeTruthy();
});

test('home-visit services carry the tag, and only those', async () => {
  setMockParams({ id: ids.barber });
  await renderWithProviders(<BusinessPage />);
  const name = await screen.findByText('قص شعر وحلاقة لحية');
  expect(screen.getAllByText(ar.business.homeVisitTag)).toHaveLength(1);
  // The tag sits in the card of that service: climb from the name to the card that holds both it and the tag.
  let card = name.parent;
  while (card && within(card).queryAllByText(ar.business.homeVisitTag).length === 0) card = card.parent;
  expect(card).toBeTruthy();
  expect(within(card!).getAllByText('قص شعر وحلاقة لحية')).toHaveLength(1);
  expect(within(card!).getAllByText(ar.business.homeVisitTag)).toHaveLength(1);
  // Not shared with another service's card: that card holds one book button only.
  expect(within(card!).getAllByRole('button')).toHaveLength(1);
});

test('home visits on and the service marked, but no location: no tag, as the booking flow offers none', async () => {
  setMockParams({ id: ids.barber });
  const backend = backendWith(ids.barber, (b) => ({ ...b, homeVisits: true, lat: null, lng: null }));
  await renderWithProviders(<BusinessPage />, { backend });
  await screen.findByText('قص شعر وحلاقة لحية');
  expect(screen.queryByText(ar.business.homeVisitTag)).toBeNull();
});

test('a business without home visits shows no tag', async () => {
  setMockParams({ id: ids.spa });
  await renderWithProviders(<BusinessPage />);
  await screen.findByText('سبا الواحة');
  await screen.findByRole('radio', { name: ar.gender.women });
  expect(screen.queryByText(ar.business.homeVisitTag)).toBeNull();
});

// Plan 52 (0063): the district and the description in English where the business gave them.
describe('the district and description in English', () => {
  const AR_DISTRICT = 'حي الصفراء';
  const AR_DESCRIPTION = 'صالون حلاقة رجالي بخدمة سريعة وأسعار مناسبة.';
  const render = async (lang: 'ar' | 'en', patch: (b: BusinessDetail) => BusinessDetail = (b) => b) => {
    setMockParams({ id: ids.barber });
    return renderWithProviders(<BusinessPage />, { backend: backendWith(ids.barber, patch), lang });
  };

  test('in English the page shows the English district and description', async () => {
    await render('en', (b) => ({ ...b, districtEn: 'Al Safra', descriptionEn: 'Quick service, fair prices.' }));
    expect(await screen.findByText('Quick service, fair prices.')).toBeTruthy();
    expect(screen.getByText('Al Safra')).toBeTruthy();
    expect(screen.queryByText(AR_DISTRICT)).toBeNull();
    expect(screen.queryByText(AR_DESCRIPTION)).toBeNull();
  });
  test('in English with no English text the Arabic shows, never an empty line', async () => {
    await render('en', (b) => ({ ...b, districtEn: '', descriptionEn: '' }));
    expect(await screen.findByText(AR_DESCRIPTION)).toBeTruthy();
    expect(screen.getByText(AR_DISTRICT)).toBeTruthy();
  });
  test('in English a blank English text counts as none', async () => {
    await render('en', (b) => ({ ...b, districtEn: '  ', descriptionEn: ' ' }));
    expect(await screen.findByText(AR_DESCRIPTION)).toBeTruthy();
    expect(screen.getByText(AR_DISTRICT)).toBeTruthy();
  });
  test('in Arabic the Arabic shows even when English exists', async () => {
    await render('ar', (b) => ({ ...b, districtEn: 'Al Safra', descriptionEn: 'Quick service, fair prices.' }));
    expect(await screen.findByText(AR_DESCRIPTION)).toBeTruthy();
    expect(screen.getByText(AR_DISTRICT)).toBeTruthy();
    expect(screen.queryByText('Al Safra')).toBeNull();
    expect(screen.queryByText('Quick service, fair prices.')).toBeNull();
  });
  test('the demo business has English text, so English shows it', async () => {
    await render('en');
    expect(await screen.findByText('Al Safra')).toBeTruthy();
    expect(screen.queryByText(AR_DISTRICT)).toBeNull();
  });
});

// Plan 59 (0071): a team member's job title in English where the business gave one.
describe("a team member's job title", () => {
  const render = async (lang: 'ar' | 'en', titleEn?: string) => {
    setMockParams({ id: ids.barber });
    return renderWithProviders(<BusinessPage />, {
      backend: backendWith(ids.barber, (b) => (titleEn === undefined ? b : { ...b, staff: b.staff.map((m) => ({ ...m, titleEn })) })), lang,
    });
  };
  test('in English the team list shows the English title', async () => {
    await render('en');
    expect(await screen.findByText('Senior barber')).toBeTruthy();
    expect(screen.queryByText('حلاق أول')).toBeNull();
  });
  test('in English with no English title it shows the Arabic one', async () => {
    await render('en', '');
    expect(await screen.findByText('حلاق أول')).toBeTruthy();
  });
  test('in Arabic the Arabic shows even when English exists', async () => {
    await render('ar');
    expect(await screen.findByText('حلاق أول')).toBeTruthy();
    expect(screen.queryByText('Senior barber')).toBeNull();
  });
});

test('the clock is light over the photo and dark again once the page has scrolled past it', async () => {
  jest.spyOn(jest.requireMock('expo'), 'isRunningInExpoGo').mockReturnValue(false);
  const Clock = () => <Text>{`clock ${useStatusBarOptions().statusBarStyle}`}</Text>;
  setMockParams({ id: ids.barber });
  await renderWithProviders(<><Clock /><BusinessPage /></>);
  const name = await screen.findByRole('header', { name: 'صالون الأناقة للرجال' });
  await fireEvent(name, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 500 } } });
  expect(screen.getByText('clock light')).toBeTruthy();
  await fireEvent.scroll(name, { nativeEvent: { contentOffset: { y: 400 } } });
  expect(screen.getByText('clock light')).toBeTruthy();
  await fireEvent.scroll(name, { nativeEvent: { contentOffset: { y: 600 } } });
  expect(screen.getByText('clock auto')).toBeTruthy();
  await fireEvent.scroll(name, { nativeEvent: { contentOffset: { y: 0 } } });
  expect(screen.getByText('clock light')).toBeTruthy();
});
