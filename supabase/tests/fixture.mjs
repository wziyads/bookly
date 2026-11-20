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
    await db.query('insert into auth.users (id, phone) values ($1, $2)', [ids[k], phone]);
  }
  for (const [k, , name, gender] of users) {
    await db.query('update profiles set full_name = $2, gender = $3 where id = $1', [ids[k], name, gender]);
  }
  await db.query('update profiles set is_admin = true where id = $1', [ids.ADMIN]);

  ids.BURAYDAH = (await db.query(`select id from cities where slug = 'buraydah'`)).rows[0].id;
  for (const d of ['2030-01-06', '2030-01-11']) {
    const t = h => `${d}T${h}:00+03:00`;
    await db.query(
      `insert into prayer_times (city_id, day, fajr, dhuhr, asr, maghrib, isha) values ($1,$2,$3,$4,$5,$6,$7)`,
      [ids.BURAYDAH, d, t('05:30'), t('12:00'), t('15:00'), t('17:30'), t('19:00')]);
  }
  return ids;
}
