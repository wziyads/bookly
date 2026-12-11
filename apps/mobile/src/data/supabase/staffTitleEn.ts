/**
 * Whether the live database has 0071 (a team member's job title in English). While false, the live backend neither selects
 * nor writes staff.title_en / staff_public.title_en, maps titleEn to '', and says so in `capabilities.staffTitleEn`, so the
 * staff editor hides the English title field. Set it to true in the commit that follows the live push of 0071.
 */
export const STAFF_TITLE_EN_LIVE = false;
