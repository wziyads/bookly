import { toAppError } from '@/lib/errors';

import { t } from './index';

/** The message a customer sees for anything that failed. Never raw server text. */
export const errorText = (e: unknown): string =>
  t(`errors.${toAppError(e).code}`, { defaultValue: t('errors.unknown') });
