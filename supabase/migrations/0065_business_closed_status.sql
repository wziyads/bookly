-- Plan 54: a business the owner closed for good has its own status.
-- Postgres cannot use a new enum value in the transaction that adds it, so this file adds the value and nothing else;
-- 0066 builds on it.
alter type business_status add value if not exists 'closed';
