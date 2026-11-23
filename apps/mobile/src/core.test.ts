import { formatDualDate } from '@app/core';

test('@app/core TypeScript source is importable under Jest', () => {
  expect(formatDualDate('2026-11-22', 'en', false)).toBe('22 November 2026 · 12 Jumada al-Akhirah 1448 AH');
});
