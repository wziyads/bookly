import type { BusinessDetail, Category, City, Pet } from '../types';

const id = (kind: string, n: number) => `00000000-0000-4000-8000-${kind}${String(n).padStart(11, '0')}`;

export const ids = {
  buraydah: id('c', 1), unaizah: id('c', 2), arRass: id('c', 3),
  barber: id('b', 1), spa: id('b', 2), events: id('b', 3),
  barberSection: id('a', 1), spaMenSection: id('a', 2), spaWomenSection: id('a', 3), eventsSection: id('a', 4),
  barberHaircut: id('d', 1), barberBeard: id('d', 2), barberFull: id('d', 3),
  spaMen: id('d', 4), spaWomen: id('d', 5), bridal: id('d', 6), evening: id('d', 7),
  barberStaff1: id('e', 1), barberStaff2: id('e', 2), spaStaffMan: id('e', 3), spaStaffWoman: id('e', 4), eventsStaff: id('e', 5),
  eventsStaff2: id('e', 6),
  petClinic: id('b', 4), petSection: id('a', 5), petCheckup: id('d', 8), petGrooming: id('d', 9), petVet: id('e', 7), petGroomer: id('e', 8),
  venue: id('b', 5), venueMen: id('a', 6), venueWomen: id('a', 7), venueEvening: id('9', 1), venueFullDay: id('9', 2),
  venueSound: id('8', 1), venueCatering: id('8', 2), venueTerms: id('7', 1), venueEid: id('6', 1), venueEidClosed: id('6', 2),
  venueVisit: id('d', 10), venueSupervisor: id('e', 9),
};

export const CITIES: City[] = [
  { id: ids.buraydah, slug: 'buraydah', nameAr: 'بريدة', nameEn: 'Buraydah' },
  { id: ids.unaizah, slug: 'unaizah', nameAr: 'عنيزة', nameEn: 'Unaizah' },
  { id: ids.arRass, slug: 'ar-rass', nameAr: 'الرس', nameEn: 'Ar Rass' },
];

export const CATEGORIES: Category[] = [
  { slug: 'barber', nameAr: 'حلاق', nameEn: 'Barber' },
  { slug: 'spa', nameAr: 'سبا', nameEn: 'Spa' },
  { slug: 'event_service', nameAr: 'خدمات المناسبات', nameEn: 'Event services' },
  { slug: 'pet_clinic', nameAr: 'عيادة بيطرية وتجميل', nameEn: 'Pet clinic & grooming' },
  { slug: 'venue', nameAr: 'قاعات واستراحات', nameEn: 'Halls & istirahas' },
];

const shifts = (): BusinessDetail['shifts'] =>
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '09:00', end: '23:00', schedule: 'regular' as const }));

/** Home-visit settings: the sample businesses use the database defaults (the customer side does not see the travel time). */
export const DEMO_HOME = { radiusKm: 10, travelMin: 30 };

const common = { cityId: ids.buraydah, closesForPrayer: false, prayerMinutes: 0, maxDaysAhead: 30, cancelFreeHours: 2, shifts: shifts(), photos: [] as string[], coverPath: null, homeVisits: false, homeFee: 0, homeRadiusKm: DEMO_HOME.radiusKm, groupBookings: false };

export const BUSINESSES: BusinessDetail[] = [
  {
    ...common, id: ids.barber, nameAr: 'صالون الأناقة للرجال', nameEn: 'Al Anaqa Men Salon', categorySlug: 'barber',
    district: 'حي الصفراء', districtEn: 'Al Safra', serves: 'men', minPrice: 30, hasFemaleStaff: false,
    description: 'صالون حلاقة رجالي بخدمة سريعة وأسعار مناسبة.', descriptionEn: 'A men\'s barber shop with quick service and fair prices.', address: 'شارع الملك عبدالعزيز، بريدة',
    phone: '+966551110001', lat: 26.3260, lng: 43.9750, homeVisits: true, homeFee: 25,
    services: [
      { id: ids.barberHaircut, sectionId: ids.barberSection, gender: 'male', nameAr: 'قص شعر', nameEn: 'Haircut', durationMin: 30, price: 30, sameGenderStaff: false, homeVisit: false },
      { id: ids.barberBeard, sectionId: ids.barberSection, gender: 'male', nameAr: 'تحديد وتشذيب اللحية', nameEn: 'Beard trim', durationMin: 45, price: 45, sameGenderStaff: false, homeVisit: false },
      { id: ids.barberFull, sectionId: ids.barberSection, gender: 'male', nameAr: 'قص شعر وحلاقة لحية', nameEn: 'Haircut and beard', durationMin: 60, price: 60, sameGenderStaff: false, homeVisit: true },
    ],
    staff: [
      { id: ids.barberStaff1, sectionId: ids.barberSection, name: 'خالد العتيبي', title: 'حلاق أول', titleEn: 'Senior barber', gender: 'male', sectionGender: 'male', photoPath: null, serviceIds: [ids.barberHaircut, ids.barberBeard, ids.barberFull] },
      { id: ids.barberStaff2, sectionId: ids.barberSection, name: 'محمد الحربي', title: 'حلاق', titleEn: 'Barber', gender: 'male', sectionGender: 'male', photoPath: null, serviceIds: [ids.barberHaircut, ids.barberBeard] },
    ],
  },
  {
    ...common, id: ids.spa, nameAr: 'سبا الواحة', nameEn: 'Al Waha Spa', categorySlug: 'spa',
    district: 'حي النخيل', districtEn: 'Al Nakheel', serves: 'both', minPrice: 200, hasFemaleStaff: true,
    description: 'سبا للرجال والنساء في قسمين منفصلين، مع جلسات مساج للاسترخاء.', descriptionEn: 'A spa for men and women in separate sections, with relaxation massage sessions.', address: 'طريق الأمير سلطان، بريدة',
    phone: '+966551110002', lat: 26.3380, lng: 43.9900,
    services: [
      { id: ids.spaMen, sectionId: ids.spaMenSection, gender: 'male', nameAr: 'مساج استرخاء للرجال', nameEn: 'Relaxation massage (men)', durationMin: 60, price: 200, sameGenderStaff: true, homeVisit: false },
      { id: ids.spaWomen, sectionId: ids.spaWomenSection, gender: 'female', nameAr: 'مساج استرخاء للنساء', nameEn: 'Relaxation massage (women)', durationMin: 60, price: 200, sameGenderStaff: true, homeVisit: false },
    ],
    staff: [
      { id: ids.spaStaffMan, sectionId: ids.spaMenSection, name: 'سعد القحطاني', title: 'أخصائي مساج', titleEn: 'Massage therapist', gender: 'male', sectionGender: 'male', photoPath: null, serviceIds: [ids.spaMen] },
      { id: ids.spaStaffWoman, sectionId: ids.spaWomenSection, name: 'نورة الدوسري', title: 'أخصائية مساج', titleEn: 'Massage therapist', gender: 'female', sectionGender: 'female', photoPath: null, serviceIds: [ids.spaWomen] },
    ],
  },
  {
    ...common, id: ids.events, nameAr: 'لمسة عروس للمكياج', nameEn: 'Lamsat Aroos Makeup', categorySlug: 'event_service',
    district: 'حي الإسكان', districtEn: 'Al Iskan', serves: 'women', minPrice: 400, hasFemaleStaff: true,
    description: 'مكياج عرائس وللمناسبات الخاصة على يد خبيرات.', descriptionEn: 'Bridal and special-occasion makeup by experienced artists.', address: 'شارع التخصصي، بريدة',
    phone: '+966551110003', lat: 26.3100, lng: 43.9600, homeVisits: true, homeFee: 100,
    // Two make-up artists for both services, so a group of two can be booked together.
    groupBookings: true,
    services: [
      { id: ids.bridal, sectionId: ids.eventsSection, gender: 'female', nameAr: 'مكياج عروس', nameEn: 'Bridal makeup', durationMin: 180, price: 1500, sameGenderStaff: false, homeVisit: true },
      { id: ids.evening, sectionId: ids.eventsSection, gender: 'female', nameAr: 'مكياج سهرة', nameEn: 'Evening makeup', durationMin: 90, price: 400, sameGenderStaff: false, homeVisit: false },
    ],
    staff: [
      { id: ids.eventsStaff, sectionId: ids.eventsSection, name: 'ريم الشمري', title: 'خبيرة مكياج', titleEn: 'Makeup artist', gender: 'female', sectionGender: 'female', photoPath: null, serviceIds: [ids.bridal, ids.evening] },
      { id: ids.eventsStaff2, sectionId: ids.eventsSection, name: 'لمى العنزي', title: 'خبيرة مكياج', titleEn: 'Makeup artist', gender: 'female', sectionGender: 'female', photoPath: null, serviceIds: [ids.bridal, ids.evening] },
    ],
  },
  {
    // Serves everyone (the booker's gender plays no part); its services sit in one section, as the clinic chose.
    ...common, id: ids.petClinic, nameAr: 'عيادة رفيق البيطرية', nameEn: 'Rafiq Vet Clinic', categorySlug: 'pet_clinic',
    district: 'حي الريان', districtEn: 'Al Rayyan', serves: 'both', minPrice: 80, hasFemaleStaff: false,
    description: 'عيادة بيطرية للقطط والكلاب والطيور والأرانب، مع قسم لتجميل الحيوانات الأليفة.', descriptionEn: 'A veterinary clinic for cats, dogs, birds and rabbits, with a pet grooming section.', address: 'طريق الملك فهد، بريدة',
    phone: '+966551110004', lat: 26.3450, lng: 43.9650,
    services: [
      { id: ids.petCheckup, sectionId: ids.petSection, gender: 'male', nameAr: 'كشف عام', nameEn: 'General check-up', durationMin: 30, price: 120, sameGenderStaff: false, homeVisit: false },
      { id: ids.petGrooming, sectionId: ids.petSection, gender: 'male', nameAr: 'تجميل واستحمام', nameEn: 'Grooming and bath', durationMin: 60, price: 80, sameGenderStaff: false, homeVisit: false,
        sizePrices: { small: 80, medium: 120, large: 180 } },
    ],
    staff: [
      { id: ids.petVet, sectionId: ids.petSection, name: 'د. فهد السبيعي', title: 'طبيب بيطري', titleEn: 'Veterinarian', gender: 'male', sectionGender: 'male', photoPath: null, serviceIds: [ids.petCheckup, ids.petGrooming] },
      { id: ids.petGroomer, sectionId: ids.petSection, name: 'سلمان الرشيدي', title: 'مختص تجميل حيوانات', titleEn: 'Pet groomer', gender: 'male', sectionGender: 'male', photoPath: null, serviceIds: [ids.petGrooming] },
    ],
  },
  {
    // A venue (0041): booked as a session on a date, per section; its sessions, prices, add-ons and terms are in venueSeed.
    // It takes site visits (0043): 30 minutes, received by its supervisor in the men's hall, Saturday to Thursday
    // 16:00–22:00 with prayer times blocked (demo/rules.ts); it closes for prayer.
    ...common, id: ids.venue, nameAr: 'قاعة الريان للاحتفالات', nameEn: 'Al Rayyan Hall', categorySlug: 'venue',
    district: 'حي الخليج', districtEn: 'Al Khaleej', serves: 'both', minPrice: 5000, hasFemaleStaff: false, maxDaysAhead: 365, cancelFreeHours: 48, shifts: [],
    closesForPrayer: true, prayerMinutes: 30,
    description: 'قاعة أفراح ومناسبات بقسمين منفصلين للرجال والنساء، بمواقف واسعة ومسرح وصوتيات.', descriptionEn: 'A wedding and events hall with separate men\'s and women\'s sections, wide parking, a stage and a sound system.', address: 'طريق الملك عبدالله، بريدة',
    phone: '+966551110005', lat: 26.3550, lng: 43.9450, services: [],
    staff: [
      { id: ids.venueSupervisor, sectionId: ids.venueMen, name: 'سعد القحطاني', title: 'مشرف القاعة', titleEn: 'Hall supervisor', gender: 'male', sectionGender: 'male', photoPath: null, serviceIds: [ids.venueVisit] },
    ],
    siteVisits: [
      { id: ids.venueVisit, sectionId: ids.venueMen, gender: 'male', nameAr: 'زيارة معاينة', nameEn: 'Site visit', durationMin: 30, price: 0, sameGenderStaff: false, homeVisit: false },
    ],
    venueType: 'hall', amenities: ['parking', 'prayer_room', 'private_entrance', 'sound_system', 'stage'],
  },
];

/** The demo customer's two pets, there from the first sign-in. */
export const DEMO_PETS: Omit<Pet, 'photoUrl'>[] = [
  { id: '32000000-0000-4000-8000-000000000001', name: 'لولو', species: 'cat', breed: 'شيرازي', birthDate: '2023-03-10', sex: 'female', weightKg: 4.2, size: 'small', photoPath: null },
  { id: '32000000-0000-4000-8000-000000000002', name: 'رعد', species: 'dog', breed: 'جيرمن شيبرد', birthDate: '2021-06-01', sex: 'male', weightKg: 32, size: 'large', photoPath: null },
];

export const SEED = { ids, CITIES, CATEGORIES, BUSINESSES };
