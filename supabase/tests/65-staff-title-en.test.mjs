import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 59 (0071): a team member's job title in English too. staff.title_en is optional (empty means "show the Arabic"),
// owners write it like title, and staff_public is 0011's view plus that column at the end.
const db = await makeDb();
const F = await seedFixture(db);

test('an owner can set title_en on their own team member (insert and update), and it reads back', async () => {
  const ins = await as(db, F.OWNER,
    `insert into staff (business_id, section_id, name, title, title_en, gender)
     values ($1, $2, 'Khaled', 'حلاق أول', 'Senior barber', 'male') returning id, title_en`,
    [F.BARBER, F.BARBER_SECTION]);
  assert.equal(ins.rows[0].title_en, 'Senior barber');
  await as(db, F.OWNER, `update staff set title_en = 'Barber' where id = $1`, [ins.rows[0].id]);
  const r = await as(db, F.OWNER, 'select title_en from staff where id = $1', [ins.rows[0].id]);
  assert.equal(r.rows[0].title_en, 'Barber');
});

test("another business's owner cannot set it", async () => {
  const u = await as(db, F.OWNER2, `update staff set title_en = 'Hacked' where id = $1`, [F.S1]);
  assert.equal(u.affectedRows, 0);
  assert.equal((await db.query('select title_en from staff where id = $1', [F.S1])).rows[0].title_en, '');
  await assert.rejects(as(db, F.OWNER2,
    `insert into staff (business_id, section_id, name, title_en, gender) values ($1, $2, 'X', 'Y', 'male')`,
    [F.BARBER, F.BARBER_SECTION]), /row-level security/);
});

test('staff_public returns title_en for an active member of an approved business, as anonymous and signed in; empty by default', async () => {
  await db.query(`update staff set title_en = 'Massage therapist', title = 'أخصائي مساج' where id = $1`, [F.TM]);
  for (const uid of [null, F.CUST_M]) {
    const r = await as(db, uid, 'select id, title, title_en from staff_public where id = any($1) order by name', [[F.TM, F.TF]]);
    const by = Object.fromEntries(r.rows.map(x => [x.id, x]));
    assert.equal(by[F.TM].title_en, 'Massage therapist');
    assert.equal(by[F.TM].title, 'أخصائي مساج');
    assert.equal(by[F.TF].title_en, '');
  }
});

test('staff_public still hides inactive members and unapproved businesses, and a photo without consent', async () => {
  await db.query(`update staff set active = false where id = $1`, [F.S2]);
  await db.query(`update staff set title_en = 'Hidden' where id = $1`, [F.S2]);
  const inactive = await as(db, null, 'select 1 from staff_public where id = $1', [F.S2]);
  assert.equal(inactive.rows.length, 0);
  await db.query(`update staff set active = true where id = $1`, [F.S2]);

  const pend = (await db.query(
    `insert into staff (business_id, section_id, name, gender)
     select $1, id, 'P', 'male' from sections where business_id = $1 limit 1 returning id`, [F.PENDING_BIZ])).rows[0].id;
  assert.equal((await as(db, null, 'select 1 from staff_public where id = $1', [pend])).rows.length, 0);

  await db.query(`update staff set photo_path = 'staff/' || id::text || '/y.jpg', show_photo = false where id = $1`, [F.TM]);
  let r = await as(db, null, 'select photo_path from staff_public where id = $1', [F.TM]);
  assert.equal(r.rows[0].photo_path, null);
  await db.query(`update staff set show_photo = true where id = $1`, [F.TM]);
  r = await as(db, null, 'select photo_path from staff_public where id = $1', [F.TM]);
  assert.equal(r.rows[0].photo_path, `staff/${F.TM}/y.jpg`);
  await db.query(`update businesses set hide_staff_photos = true where id = $1`, [F.SPA]);
  r = await as(db, null, 'select photo_path from staff_public where id = $1', [F.TM]);
  assert.equal(r.rows[0].photo_path, null);
  await db.query(`update businesses set hide_staff_photos = false where id = $1`, [F.SPA]);
});

test("staff_public's columns are 0011's in the same order, then title_en", async () => {
  const r = await db.query(
    `select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'staff_public' order by ordinal_position`);
  assert.deepEqual(r.rows.map(x => x.column_name),
    ['id', 'business_id', 'section_id', 'name', 'title', 'gender', 'photo_path', 'title_en']);
});

test('nobody can write to staff_public; the view is still a security barrier', async () => {
  for (const role of ['anon', 'authenticated']) {
    const r = await db.query(
      `select has_table_privilege($1, 'staff_public', 'select') as sel,
              has_table_privilege($1, 'staff_public', 'insert') as ins,
              has_table_privilege($1, 'staff_public', 'update') as upd,
              has_table_privilege($1, 'staff_public', 'delete') as del`, [role]);
    assert.deepEqual(r.rows[0], { sel: true, ins: false, upd: false, del: false });
  }
  for (const uid of [null, F.OWNER]) {
    await assert.rejects(as(db, uid, `update staff_public set title_en = 'x'`));
    await assert.rejects(as(db, uid, `delete from staff_public`));
  }
  const r = await db.query(`select reloptions from pg_class where relname = 'staff_public'`);
  assert.ok(r.rows[0].reloptions.includes('security_barrier=true'));
});
