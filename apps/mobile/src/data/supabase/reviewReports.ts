/**
 * Whether the live database has 0067 (reporting reviews, deleting one's own, the word filter, the admins' decisions). While
 * false, the live backend never calls report_review, my_review, delete_my_review, admin_keep_review, admin_remove_reply or
 * admin_set_reviewer_blocked and never sends p_reported, says so in `capabilities.reviewReports`, and the app looks as before:
 * no report button, no own review, no rule under the form, no admin tabs or tools. Set it to true in the commit that follows the
 * live push of 0067 (with regenerated types).
 */
export const REVIEW_REPORTS_LIVE = false;
