// Removes stale build output from <repo>/assets/ before a build. Nothing else, ever.
//
// Safety rules:
//  - the target is computed from this file's location, never from arguments or env vars
//  - it must resolve (after following symlinks) to exactly <repo root>/assets
//  - the repo root must contain .git and app/ (proves we are in the right place)
//  - <repo>/assets itself must be a real directory, not a symlink
//  - only its contents are removed; symlinks inside are unlinked, never followed
import { lstat, readdir, realpath, rm, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(appDir, '..');
const target = path.join(repoRoot, 'assets');

function fail(msg) { console.error('[clean-assets] refusing to run: ' + msg); process.exit(1); }

if (!existsSync(path.join(repoRoot, '.git')) || !existsSync(path.join(repoRoot, 'app', 'package.json'))) fail('repo root not recognised: ' + repoRoot);
if (!existsSync(target)) { console.log('[clean-assets] nothing to clean'); process.exit(0); }
const st = await lstat(target);
if (st.isSymbolicLink() || !st.isDirectory()) fail(target + ' is not a plain directory');
const realTarget = await realpath(target);
if (realTarget !== path.join(await realpath(repoRoot), 'assets')) fail('assets path resolves elsewhere: ' + realTarget);

let n = 0;
for (const name of await readdir(realTarget)) {
  const p = path.join(realTarget, name);
  if (path.dirname(p) !== realTarget) fail('unexpected entry ' + name);
  const s = await lstat(p);
  if (s.isSymbolicLink()) await unlink(p); else await rm(p, { recursive: true, force: true });
  n++;
}
console.log(`[clean-assets] removed ${n} old entr${n === 1 ? 'y' : 'ies'} from assets/`);
