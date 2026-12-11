-- Plan 59: a team member's job title in English too. The Arabic title stays as it is (optional); the English one is
-- optional as well (empty means "show the Arabic") and owners write it like the Arabic one (staff_write, 0010; the table
-- grants of 0013 cover a new column). No length limit, matching title. Staff names are people's names and stay as typed.
--
-- staff_public is 0011's definition plus title_en as its last column (create or replace only allows new columns at the
-- end): same columns and order, security_barrier, the photo case, the join and the where. Grants survive.
-- Nothing else returns a staff title.
set lock_timeout = '5s';

alter table staff add column title_en text not null default '';

create or replace view staff_public with (security_barrier) as
select s.id, s.business_id, s.section_id, s.name, s.title, s.gender,
       case when s.show_photo and not b.hide_staff_photos then s.photo_path end as photo_path,
       s.title_en
from staff s
join businesses b on b.id = s.business_id
where b.status = 'approved' and s.active;
