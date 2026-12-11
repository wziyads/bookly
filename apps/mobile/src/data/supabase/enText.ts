/**
 * Whether the live database has 0063 (a business's district and description in English). While false, the live backend
 * neither selects nor writes businesses.district_en / description_en, and says so in `capabilities.enText`, so the settings
 * form hides the English fields. True since 0063 went live (2026-12-11, owner's yes; types regenerated).
 * The functions' own district_en is read whenever a row has it.
 */
export const EN_TEXT_LIVE = true;
