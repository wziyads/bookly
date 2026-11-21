const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

export async function seedFixture(db) {
  const ids = {
    OWNER: id(1), OWNER2: id(2), STAFF_USER: id(3), CUST_M: id(4),
    CUST_F: id(5), CUST_NOGENDER: id(6), ADMIN: id(7),
  };
  const users = [
    ['OWNER', null, 'Owner One', null],
    ['OWNER2', null, 'Owner Two', null],
    ['STAFF_USER', '+966500000001', 'Staff User', 'male'],
    ['CUST_M', null, 'Customer M', 'male'],
    ['CUST_F', null, 'Customer F', 'female'],
    ['CUST_NOGENDER', null, 'Customer X', null],
    ['ADMIN', null, 'Admin', null],
  ];
  for (const [k, phone] of users.map(u => u.slice(0, 2))) {
    await db.query(
      'insert into auth.users (id, phone, phone_confirmed_at) values ($1, $2, case when $2::text is null then null else now() end)',
      [ids[k], phone]);
  }
  for (const [k, , name, gender] of users) {
    await db.query('update profiles set full_name = $2, gender = $3 where id = $1', [ids[k], name, gender]);
  }
  await db.query('update profiles set is_admin = true where id = $1', [ids.ADMIN]);

  ids.BURAYDAH = (await db.query(`select id from cities where slug = 'buraydah'`)).rows[0].id;
  for (const d of ['2030-01-06', '2030-01-07', '2030-01-11']) {
    const t = h => `${d}T${h}:00+03:00`;
    await db.query(
      `insert into prayer_times (city_id, day, fajr, dhuhr, asr, maghrib, isha) values ($1,$2,$3,$4,$5,$6,$7)`,
      [ids.BURAYDAH, d, t('05:30'), t('12:00'), t('15:00'), t('17:30'), t('19:00')]);
  }

  const biz = async (key, owner, cat, name, serves, extra = {}) => {
    const r = await db.query(
      `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status,
         closes_for_prayer, prayer_minutes, jumuah_minutes, slot_interval_min, min_notice_min, max_days_ahead)
       values ($1,$2,$3,$4,'1010000000',$5,$6,$7,$8,$9,30,0,36500) returning id`,
      [ids[owner], cat, name, ids.BURAYDAH, serves, extra.status ?? 'approved',
       extra.prayer ?? true, extra.pm ?? 30, extra.jm ?? 60]);
    ids[key] = r.rows[0].id;
  };
  await biz('BARBER', 'OWNER', 'barber', 'Barber', 'men');
  await biz('SPA', 'OWNER2', 'spa', 'Spa', 'both', { prayer: false });
  await biz('SALON', 'OWNER2', 'event_service', 'Salon', 'women');
  await biz('PENDING_BIZ', 'OWNER2', 'barber', 'Pending', 'men', { status: 'pending' });

  const section = async (biz, g) => (await db.query(
    'select id from sections where business_id = $1 and gender = $2', [ids[biz], g])).rows[0].id;
  ids.BARBER_SECTION = await section('BARBER', 'male');
  ids.SPA_M = await section('SPA', 'male');
  ids.SPA_F = await section('SPA', 'female');
  ids.SALON_SECTION = await section('SALON', 'female');

  const staff = async (key, biz, sec, name, gender, phone = null) => {
    ids[key] = (await db.query(
      `insert into staff (business_id, section_id, name, gender, phone, show_photo)
       values ($1,$2,$3,$4,$5,false) returning id`,
      [ids[biz], ids[sec], name, gender, phone])).rows[0].id;
  };
  await staff('S1', 'BARBER', 'BARBER_SECTION', 'S1', 'male', '0500000001');
  await staff('S2', 'BARBER', 'BARBER_SECTION', 'S2', 'male');
  await staff('TM', 'SPA', 'SPA_M', 'TM', 'male');
  await staff('TF', 'SPA', 'SPA_F', 'TF', 'female');
  await staff('ARTIST', 'SALON', 'SALON_SECTION', 'Artist', 'female');

  const room = async (key, sec, name) => {
    ids[key] = (await db.query('insert into rooms (business_id, section_id, name) values ($1,$2,$3) returning id',
      [ids.SPA, ids[sec], name])).rows[0].id;
  };
  await room('RM1', 'SPA_M', 'Room M1');
  await room('RF1', 'SPA_F', 'Room F1');

  const service = async (key, biz, sec, name, dur, buf, price, o = {}) => {
    ids[key] = (await db.query(
      `insert into services (business_id, section_id, name_ar, duration_min, buffer_min, price,
         same_gender_staff, through_prayer, needs_room) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [ids[biz], ids[sec], name, dur, buf, price, o.sg ?? false, o.tp ?? false, o.room ?? false])).rows[0].id;
  };
  await service('HAIRCUT', 'BARBER', 'BARBER_SECTION', 'Haircut', 30, 0, 40);
  await service('MASSAGE_M', 'SPA', 'SPA_M', 'Massage M', 60, 15, 200, { sg: true, room: true });
  await service('MASSAGE_F', 'SPA', 'SPA_F', 'Massage F', 60, 15, 200, { sg: true, room: true });
  await service('BRIDAL', 'SALON', 'SALON_SECTION', 'Bridal', 180, 0, 1500, { tp: true });

  for (const [s, v] of [['S1', 'HAIRCUT'], ['S2', 'HAIRCUT'], ['TM', 'MASSAGE_M'], ['TF', 'MASSAGE_F'], ['ARTIST', 'BRIDAL']]) {
    await db.query('insert into staff_services (staff_id, service_id) values ($1,$2)', [ids[s], ids[v]]);
  }

  const shift = async (st, wd, a, b) => {
    await db.query('insert into shifts (staff_id, weekday, start_time, end_time) values ($1,$2,$3,$4)',
      [ids[st], wd, a, b]);
  };
  await shift('S1', 0, '09:00', '12:30');
  await shift('S1', 0, '16:00', '01:00');
  await shift('S2', 0, '16:00', '22:00');
  await shift('S1', 5, '09:00', '14:00');
  await shift('TM', 0, '10:00', '18:00');
  await shift('TF', 0, '10:00', '18:00');
  await shift('ARTIST', 0, '13:00', '23:00');
  return ids;
}
