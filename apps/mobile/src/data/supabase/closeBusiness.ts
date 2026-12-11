/**
 * Whether the live database has 0065 and 0066 (an owner closes a business for good, then deletes the account). While false,
 * the live backend never calls close_business or closing_summary, says so in `capabilities.closeBusiness`, and the app shows
 * no close button, no admin "closed" tab and keeps today's `owns_business` text. True since 0065 and 0066 went live
 * (2026-12-11, owner's yes; types regenerated).
 */
export const CLOSE_BUSINESS_LIVE = true;
