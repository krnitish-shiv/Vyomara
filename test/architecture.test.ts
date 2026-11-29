/**
 * Enforces the layer rule from docs/code-organisation.md §3.2: a module may
 * import its own layer or a lower one, never a higher one. Today's known
 * violations are allow-listed; Step R removes them one by one (R9 empties the
 * list). A stale allow-list entry also fails, so the list can only shrink.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');

/** Top-level module → layer. Legacy folders keep a layer until they are moved. */
const LAYERS: Readonly<Record<string, number>> = {
  core: 0,
  types: 0, // legacy src/types.ts → core/types.ts
  config: 1,
  diagnostics: 1,
  session: 1,
  storage: 1,
  engines: 1,
  connectors: 1,
  tasks: 1,
  desktop: 1, // legacy, mixed → engines, connectors, voice, governance, main/ipc
  tools: 2,
  voice: 2,
  agent: 3,
  empire: 4,
  app: 5,
  main: 6,
  cli: 6,
  preload: 6,
};

/** The renderer may import only these (plus itself): `core` and the renderer-safe `voice/shared`. */
const RENDERER_MAY_IMPORT = new Set(['core', 'voice/shared']);

/** `from-file -> to-module` pairs that break the rule today. Only ever remove lines. */
const ALLOWED_VIOLATIONS = new Set<string>([
  'src/connectors/chrome.ts -> tools',
  'src/connectors/mac/launcher.ts -> tools',
  'src/connectors/mac/system-control.ts -> tools',
  'src/connectors/mcp/client.ts -> tools',
  'src/connectors/shell/runner.ts -> tools',
  'src/connectors/web/client.ts -> tools',
  'src/desktop/action-approval.ts -> tools',
  'src/desktop/contracts.ts -> tools',
  'src/desktop/file-operation-approval.ts -> tools',
  'src/desktop/full-control.ts -> tools',
  'src/engines/llm/ollama/client.ts -> tools',
  'src/engines/llm/ollama/wire.ts -> tools',
  'src/engines/llm/placeholder.ts -> tools',
  'src/engines/llm/provider.ts -> tools',
  'src/renderer/src/features/ledger/UnfinishedTasks.tsx -> desktop',
  'src/renderer/src/ui/App.tsx -> desktop',
  'src/renderer/src/ui/activity.ts -> desktop',
  'src/renderer/src/ui/activity.ts -> diagnostics',
  'src/renderer/src/ui/approvals.tsx -> desktop',
  'src/renderer/src/ui/memories-panel.tsx -> desktop',
  'src/renderer/src/ui/models-panel.tsx -> desktop',
  'src/renderer/src/ui/permissions-panel.tsx -> desktop',
  'src/renderer/src/ui/pip.tsx -> desktop',
  'src/tools/agent/delegate.ts -> agent',
  'src/types.ts -> diagnostics',
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/u.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

/** `src/agent/x.ts` → `agent`; `src/cli.ts` → `cli`; outside src → undefined. */
function moduleOf(path: string): string | undefined {
  const rel = relative(SRC, path);
  if (rel.startsWith('..')) return undefined;
  const first = rel.split(sep)[0] ?? '';
  return first.replace(/\.tsx?$/u, '');
}

function relativeImports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const found: string[] = [];
  for (const match of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/gu)) {
    const spec = match[1];
    if (spec) found.push(resolve(dirname(file), spec));
  }
  return found;
}

function violations(): string[] {
  const out = new Set<string>();
  for (const file of sourceFiles(SRC)) {
    const from = moduleOf(file);
    if (!from) continue;
    const label = relative(ROOT, file).split(sep).join('/');
    for (const target of relativeImports(file)) {
      const to = moduleOf(target);
      if (!to || to === from) continue;
      if (from === 'renderer') {
        const sub = relative(SRC, target).split(sep).slice(0, 2).join('/');
        if (!RENDERER_MAY_IMPORT.has(to) && !RENDERER_MAY_IMPORT.has(sub)) out.add(`${label} -> ${to}`);
        continue;
      }
      const fromLayer = LAYERS[from];
      const toLayer = LAYERS[to];
      if (fromLayer === undefined) throw new Error(`No layer for module "${from}"; add it to LAYERS.`);
      if (to === 'renderer' || toLayer === undefined || toLayer > fromLayer) out.add(`${label} -> ${to}`);
    }
  }
  return [...out].sort();
}

test('every src module has a layer', () => {
  const modules = new Set(sourceFiles(SRC).map((f) => moduleOf(f) ?? ''));
  modules.delete('renderer');
  for (const name of modules) assert.ok(name in LAYERS, `add "${name}" to LAYERS`);
});

test('imports never point to a higher layer (except the allow-list)', () => {
  const found = violations();
  const added = found.filter((v) => !ALLOWED_VIOLATIONS.has(v));
  assert.deepEqual(added, [], 'new layer violation(s); import a lower layer or move the code');
});

test('the allow-list has no stale entries', () => {
  const found = new Set(violations());
  const stale = [...ALLOWED_VIOLATIONS].filter((v) => !found.has(v));
  assert.deepEqual(stale, [], 'fixed violation(s): remove them from ALLOWED_VIOLATIONS');
});
