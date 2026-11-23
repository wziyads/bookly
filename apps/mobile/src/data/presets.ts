/** Common barber services offered at sign-up (spec 8.6); prices are starting points the owner edits. */
export const BARBER_PRESETS: readonly { nameAr: string; nameEn: string; durationMin: number; price: number }[] = [
  { nameAr: 'قص شعر', nameEn: 'Haircut', durationMin: 30, price: 30 },
  { nameAr: 'تحديد اللحية', nameEn: 'Beard trim', durationMin: 20, price: 20 },
  { nameAr: 'قص شعر ولحية', nameEn: 'Haircut and beard', durationMin: 45, price: 45 },
  { nameAr: 'قص شعر أطفال', nameEn: 'Kids haircut', durationMin: 20, price: 25 },
];
