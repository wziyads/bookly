/**
 * Whether the live database has 0068 (reporting a business, and the admins' decision). While false, the live backend never calls
 * report_business, admin_business_reports or admin_keep_business, says so in `capabilities.businessReports`, and the app looks as
 * before: no report button on the business page, no reported list, card or page button for the admins. Set it to true in the commit
 * that follows the live push of 0068 (which comes after 0067), with regenerated types.
 */
export const BUSINESS_REPORTS_LIVE = false;
