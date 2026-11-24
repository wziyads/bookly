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
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const OUT = 'dist/demo';
const APP_JSON = `${APP}app.json`;
// `eas update` installs expo-updates when package.json lacks it (editing these files) and may rewrite app.json.
// All three are put back afterwards, so the demo leaves no trace in the project.
const RESTORE = [APP_JSON, `${APP}package.json`, `${ROOT}package-lock.json`];

const args = process.argv.slice(2);
const checkOnly = args.includes('--check-only');
const message = args.find((a) => !a.startsWith('--')) ?? 'Bookly demo (sample data only)';

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: APP, stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs.slice(0, 2).join(' ')} failed (exit ${r.status ?? r.signal})`);
  return r;
}

const gitChanges = () =>
  spawnSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: ROOT, encoding: 'utf8' }).stdout;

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
      if (!m) continue;
      const quoted = m[2].match(/^(["'])(.*)\1/);
      add(m[1], quoted ? quoted[2] : m[2].replace(/\s+#.*$/, ''), file);
    }
  }
  return known;
}

// Ctrl-C, a closed terminal or a kill stops the running child command (which makes `run` throw) and is noted here,
// so `finally` still puts the files back and nothing is uploaded after it. Node handles the signal only once the
// event loop turns, hence the checkpoints.
let interrupted = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { interrupted = true; });
async function checkpoint() {
  await new Promise(setImmediate);
  if (interrupted) throw new Error('stopped; nothing was published');
}

const originals = RESTORE.map((file) => [file, readFileSync(file, 'utf8')]);
const changesBefore = gitChanges();
try {
  // EAS evaluates the app config with the EAS environment's (live) values and uploads it in the update's manifest.
  // A static app.json cannot pick them up; an app.config.* file could, so refuse to run with one.
  const dynamic = ['app.config.js', 'app.config.ts', 'app.config.mjs', 'app.config.cjs'].filter((f) => existsSync(`${APP}${f}`));
  if (dynamic.length > 0) throw new Error(`${dynamic.join(', ')} could put live values in the update's manifest; nothing was published`);

  // Expo Go updates need these two settings. They stay out of the committed app.json because the store builds
  // will choose their own runtime version policy.
  const config = JSON.parse(originals[0][1]);
  config.expo.runtimeVersion = { policy: 'sdkVersion' };
  config.expo.updates = { url: `https://u.expo.dev/${config.expo.extra.eas.projectId}` };
  writeFileSync(APP_JSON, `${JSON.stringify(config, null, 2)}\n`);

  const env = { ...process.env, EXPO_NO_DOTENV: '1' };
  for (const name of Object.keys(env)) if (name.startsWith('EXPO_PUBLIC_SUPABASE_')) delete env[name];

  // A production export only: dev bundles read .env files directly and ignore EXPO_NO_DOTENV.
  rmSync(`${APP}${OUT}`, { recursive: true, force: true });
  run('npx', ['expo', 'export', '--platform', 'ios', '--platform', 'android', '--output-dir', OUT, '--clear'], { env });
  await checkpoint();

  const { bundles, found } = findLiveValues(`${APP}${OUT}`, knownLiveValues());
  if (bundles === 0) throw new Error(`no bundle found in ${OUT}; nothing was published`);
  if (found.length > 0) {
    throw new Error(`live Supabase values in the demo bundle; nothing was published:\n  ${found.join('\n  ')}`);
  }
  console.log(`\nChecked ${bundles} bundles: no live Supabase address or key.`);
  await checkpoint();

  if (checkOnly) {
    console.log('--check-only: nothing published.');
  } else {
    // --skip-bundler uploads exactly the folder checked above. EAS requires --environment; with a static app.json
    // its values reach neither the bundle nor the manifest.
    run('npx', ['eas-cli@latest', 'update', '--branch', 'demo', '--message', message, '--skip-bundler',
      '--input-dir', OUT, '--environment', 'preview', '--non-interactive'], { env });
    console.log('\nPublished. Share link: open the update on expo.dev (EAS Dashboard link above) and use "Preview".');
  }
} catch (e) {
  console.error(`\npublish-demo: ${e.message}`);
  process.exitCode = 1;
} finally {
  for (const [file, text] of originals) writeFileSync(file, text);
  const changesAfter = gitChanges();
  if (changesAfter !== changesBefore) {
    console.error(`\npublish-demo: the project still differs from before the run; check \`git status\`:\n${changesAfter}`);
    process.exitCode = 1;
  }
}
