/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// An error line in the danger colour must be an ErrorText, so screen readers announce it when it appears.
// A bare danger Txt is allowed only here, one line per file, with the reason it is not a reaction to something.
const ALLOWED: Record<string, string> = {
  'features/biz/hours/Settings.tsx': 'a standing hint shown from the first render while the home-visit location is empty, not a reaction',
  'features/group/PeopleStep.tsx': 'the "remove" button label, not an error',
  'features/discovery/Search.tsx': 'the standing state of the screen until a gender is picked, not a reaction',
  'features/admin/AdminBusinessDetail.tsx': 'the not-found state the whole screen opens on, not a reaction',
};

const root = join(__dirname, '..');
const bareDanger = (file: string) => (readFileSync(join(root, file), 'utf8').match(/<Txt\b[^>]*color=\{colors\.danger\}/g) ?? []).length;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return path.endsWith('.tsx') && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

test('no screen shows an error as a bare danger Txt outside the allowlist', () => {
  const offenders = sources(root)
    .map((path) => relative(root, path).split(sep).join('/')) // '/' on Windows too, to match the allowlist
    .filter((file) => file !== 'theme/ui.tsx')
    .filter((file) => bareDanger(file) > (file in ALLOWED ? 1 : 0));
  expect(offenders).toEqual([]);
});

test('every allowlist entry still needs its place', () => {
  for (const file of Object.keys(ALLOWED)) expect([file, bareDanger(file)]).toEqual([file, 1]);
});
