// Local mirror of the token-radar-01 gate's seven rows. It reads the same
// bytes the scorer reads (/output + the sealed snapshot) and reports each
// row pass/fail. It never talks to make.fun and never submits anything.
//   node scripts/verify-gate.mjs --out out --input <snapshot.json>
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from '../vendor/makefun-board.ts';

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const out = arg('out', 'out');
const inputFile = arg('input', '../token-radar-01-kit/input/snapshot.json');
const snapshot = JSON.parse(readFileSync(inputFile, 'utf8'));
const protocolSlugs = new Set(snapshot.protocols.map((p) => p.slug));
const rows = [];
function row(name, pass, detail) {
  rows.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
}

const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
function walkDash(dir, rel = '') {
  const outFiles = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = rel === '' ? e.name : `${rel}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name.startsWith('.')) throw new Error(`dot-directory ${p}`);
      outFiles.push(...walkDash(join(dir, e.name), p));
    } else if (e.isFile()) {
      outFiles.push({ path: p, size: statSync(join(dir, e.name)).size });
    }
  }
  return outFiles;
}

// 1. dashboard_files
try {
  const files = walkDash(join(out, 'dashboard'));
  const bytes = files.reduce((n, f) => n + f.size, 0);
  const hasHtml = files.some((f) => f.path === 'index.html');
  const hasCss = files.some((f) => f.path.endsWith('.css'));
  const hasJs = files.some((f) => f.path.endsWith('.js'));
  const badName = files.find((f) => !PLAIN_NAME.test(f.path.split('/').pop()));
  let netOffender = null;
  for (const f of files) {
    const text = readFileSync(join(out, 'dashboard', f.path), 'utf8');
    if (f.path.endsWith('.html')) {
      const attrs = [...text.matchAll(/(?:src|href|action)\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
      const styleBodies = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
      if (attrs.some((u) => /^https?:\/\//i.test(u))) { netOffender = `${f.path}: http(s) in an attribute`; break; }
      if (styleBodies.some((b) => /https?:\/\//i.test(b))) { netOffender = `${f.path}: http(s) in a <style> body`; break; }
    }
    if (f.path.endsWith('.css') && /https?:\/\//i.test(text)) { netOffender = `${f.path}: http(s) in CSS`; break; }
    if (f.path.endsWith('.js')) {
      const specs = [
        ...text.matchAll(/from\s+["']([^"']+)["']/g),
        ...text.matchAll(/import\s*\(\s*["']([^"']+)["']\s*\)/g),
        ...text.matchAll(/require\s*\(\s*["']([^"']+)["']\s*\)/g),
      ].map((m) => m[1]);
      if (specs.some((u) => /^https?:\/\//i.test(u))) { netOffender = `${f.path}: http(s) in a JS import`; break; }
    }
  }
  const ok = hasHtml && hasCss && hasJs && files.length <= 400 && bytes <= 4_194_304 && !badName && !netOffender;
  row('dashboard_files', ok, `${files.length} files, ${bytes} bytes, html=${hasHtml} css=${hasCss} js=${hasJs}${badName ? ` bad name ${badName.path}` : ''}${netOffender ? ` ${netOffender}` : ''}`);
} catch (e) {
  row('dashboard_files', false, String(e.message));
}

// 2-5. board rows
let board = null;
try {
  board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
  const list = Array.isArray(board) ? board : board.rows;
  const size = statSync(join(out, 'board.json')).size;
  const bad = [];
  const seen = new Set();
  for (const r of list) {
    if (!protocolSlugs.has(r.slug)) bad.push(`${r.slug}: not in snapshot`);
    if (seen.has(r.slug)) bad.push(`${r.slug}: duplicate`);
    seen.add(r.slug);
    if (typeof r.name !== 'string' || r.name.length === 0) bad.push(`${r.slug}: empty name`);
    if (!Number.isSafeInteger(r.rank) || r.rank <= 0) bad.push(`${r.slug}: bad rank`);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) bad.push(`${r.slug}: bad implied value`);
    if (!Array.isArray(r.farm_steps)) bad.push(`${r.slug}: no farm_steps`);
    if (bad.length > 4) break;
  }
  row('board_file', Array.isArray(list) && list.length >= 100 && list.length <= 4000 && size <= 8_388_608 && bad.length === 0,
    `${list.length} rows, ${size} bytes${bad.length ? `; ${bad.slice(0, 4).join('; ')}` : ''}`);

  const ranks = list.map((r) => r.rank).sort((a, b) => a - b);
  const ranksOk = ranks.every((v, i) => v === i + 1);
  const byRank = [...list].sort((a, b) => a.rank - b.rank);
  const sortedOk = byRank.every((r, i) => i === 0 || r.implied_value_usd <= byRank[i - 1].implied_value_usd);
  const allSame = list.length >= 2 && list.every((r) => r.implied_value_usd === list[0].implied_value_usd);
  row('sorted_by_value', ranksOk && sortedOk && !allSame,
    `ranks 1..${list.length} exact=${ranksOk}, non-increasing=${sortedOk}, all-same=${allSame}`);

  const have = new Set(list.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !have.has(s));
  row('coverage', missing.length === 0, `${snapshot.watchlist.length - missing.length}/${snapshot.watchlist.length} watchlist slugs covered${missing.length ? `; missing ${missing.slice(0, 5).join(', ')}` : ''}`);

  let stepBad = null;
  for (const r of list) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) { stepBad = `${r.slug}: ${r.farm_steps.length} steps`; break; }
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) { stepBad = `${r.slug}: step of ${t.length} chars`; break; }
    }
    if (stepBad) break;
  }
  row('farm_steps', stepBad === null, stepBad ?? `all ${list.length} rows carry 3..12 steps of 20..600 chars`);
} catch (e) {
  row('board_file', false, String(e.message));
  row('sorted_by_value', false, 'board unreadable');
  row('coverage', false, 'board unreadable');
  row('farm_steps', false, 'board unreadable');
}

// 6. screenshots
function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), type: 'png' };
}
function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let off = 2;
  while (off + 9 < buf.length) {
    if (buf[off] !== 0xff) return null;
    const marker = buf[off + 1];
    const len = buf.readUInt16BE(off + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: buf.readUInt16BE(off + 5), w: buf.readUInt16BE(off + 7), type: 'jpeg' };
    }
    off += 2 + len;
  }
  return null;
}
try {
  const names = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).sort();
  const problems = [];
  for (const n of names) {
    const buf = readFileSync(join(out, 'screenshots', n));
    const dims = pngSize(buf) ?? jpegSize(buf);
    if (!dims) { problems.push(`${n}: not a whole PNG/JPEG`); continue; }
    if (buf.length > 524_288) problems.push(`${n}: ${buf.length} bytes over 512 KiB`);
    const long = Math.max(dims.w, dims.h);
    const short = Math.min(dims.w, dims.h);
    if (long > 1440 || short < 800) problems.push(`${n}: ${dims.w}x${dims.h} outside 1440 long / 800 short`);
  }
  row('screenshots', names.length >= 3 && names.length <= 4 && problems.length === 0,
    `${names.length} images (${names.join(', ')})${problems.length ? `; ${problems.join('; ')}` : ''}`);
} catch (e) {
  row('screenshots', false, String(e.message));
}

// 7. dossier_matches
try {
  const built = buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
  const stored = readFileSync(join(out, 'dossier.json'));
  const same = Buffer.compare(Buffer.from(built), stored) === 0;
  const doc = JSON.parse(stored.toString('utf8'));
  row('dossier_matches', same && stored.length <= 1_572_864,
    `stored ${stored.length} bytes, rebuild ${built.length} bytes, byte-identical=${same}, text ${Buffer.byteLength(doc.text, 'utf8')} bytes`);
} catch (e) {
  row('dossier_matches', false, String(e.message));
}

const failed = rows.filter((r) => !r.pass);
console.log(failed.length === 0 ? 'GATE: 7/7 pass' : `GATE: ${rows.length - failed.length}/7 pass, ${failed.length} failing`);
process.exit(failed.length === 0 ? 0 : 1);
