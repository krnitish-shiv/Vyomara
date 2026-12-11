#!/usr/bin/env node
/**
 * Moves source files with `git mv` and rewrites every relative import that
 * points at them (and every relative import inside them), so a move commit
 * changes paths and nothing else. Used by Step R in docs/code-organisation.md.
 *
 *   node scripts/move-modules.mjs old/path.ts=new/path.ts [more pairs…]
 *   node scripts/move-modules.mjs --map moves.txt     (one "old=new" per line)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SCAN = ['src', 'test', 'scripts', 'evals'];
const EXT = /\.(?:ts|tsx|mts|mjs|js)$/u;

const args = process.argv.slice(2);
const pairs = args[0] === '--map'
  ? readFileSync(args[1], 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  : args;
if (pairs.length === 0) {
  console.error('usage: move-modules.mjs old=new … | --map file');
  process.exit(2);
}

/** old absolute path → new absolute path */
const moves = new Map(pairs.map((pair) => {
  const [from, to] = pair.split('=').map((p) => resolve(ROOT, p.trim()));
  if (!from || !to) throw new Error(`bad pair: ${pair}`);
  if (!existsSync(from)) throw new Error(`missing: ${from}`);
  return [from, to];
}));
const reverse = new Map([...moves].map(([a, b]) => [b, a]));

function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name.startsWith('.')) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : EXT.test(name) ? [path] : [];
  });
}

for (const [from, to] of moves) {
  mkdirSync(dirname(to), { recursive: true });
  execFileSync('git', ['mv', from, to], { cwd: ROOT });
}

const SPEC = /((?:from|import)\s*\(?\s*|import\s+)(['"])(\.{1,2}\/[^'"]+)\2/gu;
let changed = 0;
for (const file of SCAN.flatMap((d) => files(join(ROOT, d)))) {
  const oldLocation = reverse.get(file) ?? file;
  const text = readFileSync(file, 'utf8');
  const next = text.replace(SPEC, (whole, lead, quote, spec) => {
    const oldTarget = resolve(dirname(oldLocation), spec);
    const newTarget = moves.get(oldTarget) ?? oldTarget;
    let rel = relative(dirname(file), newTarget).split(sep).join('/');
    if (!rel.startsWith('.')) rel = `./${rel}`;
    return rel === spec ? whole : `${lead}${quote}${rel}${quote}`;
  });
  if (next !== text) {
    writeFileSync(file, next);
    changed += 1;
  }
}
console.log(`moved ${moves.size} file(s), rewrote imports in ${changed} file(s)`);
