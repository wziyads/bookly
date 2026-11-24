// Publishes the demo (sample data only) as an EAS update on the "demo" branch: the shareable Expo Go link.
// It never builds with live Supabase values: .env files are ignored, the Supabase variables are removed, and the
// exported bundle is checked before anything is uploaded. The EAS environments hold the live keys, so a plain
// `eas update` (which bundles with them) must not be used for the demo.
//
//   npm run publish:demo -- "What changed"   export, check, publish
//   npm run publish:demo -- --check-only     export and check, publish nothing
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { findLiveValues } from './demo-bundle-check.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url));
const OUT = 'dist/demo';
const APP_JSON = `${APP}app.json`;

const args = process.argv.slice(2);
const checkOnly = args.includes('--check-only');
const message = args.find((a) => !a.startsWith('--')) ?? 'Bookly demo (sample data only)';

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: APP, stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs.slice(0, 2).join(' ')} failed (exit ${r.status ?? r.signal})`);
  return r;
}

const ENV_FILES = ['.env', '.env.local', '.env.production', '.env.production.local', '.env.development',
  '.env.development.local'];

/** The live Supabase values this machine could leak: from the shell and from the .env files Expo would read. */
function knownLiveValues() {
  const known = [];
  const add = (name, value, source) => {
    if (!name.startsWith('EXPO_PUBLIC_SUPABASE_') || !value) return;
    known.push({ name: `${name} (${source})`, value });
    if (URL.canParse(value)) known.push({ name: `${name} host (${source})`, value: new URL(value).host });
  };
  for (const [name, value] of Object.entries(process.env)) add(name, value, 'shell');
  for (const file of ENV_FILES.filter((f) => existsSync(`${APP}${f}`))) {
    for (const line of readFileSync(`${APP}${file}`, 'utf8').split('\n')) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) add(m[1], m[2].replace(/^["']|["']$/g, ''), file);
    }
  }
  return known;
}

// Let Ctrl-C stop the child command and still reach `finally`, which puts app.json back.
process.on('SIGINT', () => {});

const original = readFileSync(APP_JSON, 'utf8');
try {
  // Expo Go updates need these two settings. They stay out of the committed app.json because the store builds
  // will choose their own runtime version policy.
  const config = JSON.parse(original);
  config.expo.runtimeVersion = { policy: 'sdkVersion' };
  config.expo.updates = { url: `https://u.expo.dev/${config.expo.extra.eas.projectId}` };
  writeFileSync(APP_JSON, `${JSON.stringify(config, null, 2)}\n`);

  const env = { ...process.env, EXPO_NO_DOTENV: '1' };
  for (const name of Object.keys(env)) if (name.startsWith('EXPO_PUBLIC_SUPABASE_')) delete env[name];

  rmSync(`${APP}${OUT}`, { recursive: true, force: true });
  run('npx', ['expo', 'export', '--platform', 'ios', '--platform', 'android', '--output-dir', OUT, '--clear'], { env });

  const { bundles, found } = findLiveValues(`${APP}${OUT}`, knownLiveValues());
  if (bundles === 0) throw new Error(`no bundle found in ${OUT}; nothing was published`);
  if (found.length > 0) {
    throw new Error(`live Supabase values in the demo bundle; nothing was published:\n  ${found.join('\n  ')}`);
  }
  console.log(`\nChecked ${bundles} bundles: no live Supabase address or key.`);
  if (checkOnly) {
    console.log('--check-only: nothing published.');
  } else {
    // --skip-bundler uploads exactly the folder checked above; --environment is required by EAS but bundles nothing here.
    run('npx', ['eas-cli@latest', 'update', '--branch', 'demo', '--message', message, '--skip-bundler',
      '--input-dir', OUT, '--environment', 'preview', '--non-interactive'], { env });
    console.log('\nPublished. Share link: open the update on expo.dev (EAS Dashboard link above) and use "Preview".');
  }
} catch (e) {
  console.error(`\npublish-demo: ${e.message}`);
  process.exitCode = 1;
} finally {
  writeFileSync(APP_JSON, original);
}
