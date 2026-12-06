/**
 * Whether the live database has 0065 and 0066 (an owner closes a business for good, then deletes the account). While false,
 * the live backend never calls close_business or closing_summary, says so in `capabilities.closeBusiness`, and the app shows
 * no close button, no admin "closed" tab and keeps today's `owns_business` text. Set it to true in the commit that follows
 * the live push of 0065 and 0066 (with regenerated types).
 */
export const CLOSE_BUSINESS_LIVE = false;
