/**
 * Whether the live database has 0068 (reporting a business, and the admins' decision). While false, the live backend never calls
 * report_business, admin_business_reports or admin_keep_business, says so in `capabilities.businessReports`, and the app looks as
 * before: no report button on the business page, no reported list, card or page button for the admins. True since 0068 went live
 * (2026-12-11, owner's yes; types regenerated).
 */
export const BUSINESS_REPORTS_LIVE = true;
