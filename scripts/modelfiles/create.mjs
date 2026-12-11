// Creates Vyomara's Ollama models with pinned contexts (spec §9.3):
// vyom-worker, vyom-talker and vyom-deep, from the Modelfiles next to this
// script, with `ollama create`. It never downloads anything: a model whose
// base is not installed is skipped with the `ollama pull` line to run first.
//
//   pnpm setup:modelfiles                      # all three
//   pnpm setup:modelfiles -- --only vyom-deep --deep-base qwen3-coder:30b-a3b
//   pnpm setup:modelfiles -- --only vyom-deep --deep-base ~/.cache/vyomara-models/Qwen3-Coder-30B-A3B-Instruct-UD-Q3_K_XL.gguf
//   pnpm setup:modelfiles -- --dry-run         # print what would run
//
// Recommended Ollama settings (set them for the Ollama app, then restart it):
//   OLLAMA_FLASH_ATTENTION=1 OLLAMA_KV_CACHE_TYPE=q8_0 OLLAMA_MAX_LOADED_MODELS=3
//   OLLAMA_NUM_PARALLEL=1 OLLAMA_CONTEXT_LENGTH=12288
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MODELS = ['vyom-worker', 'vyom-talker', 'vyom-deep'];
const TAG = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/u;

const args = process.argv.slice(2).filter(arg => arg !== '--');
const option = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const dryRun = args.includes('--dry-run');
const only = option('--only');
const deepBase = option('--deep-base');
if (only !== undefined && !MODELS.includes(only)) throw new Error(`--only must be one of ${MODELS.join(', ')}.`);
/** A local GGUF file given as the deep base (absolute, or starting with ~), else undefined. */
function ggufPath(value) {
  if (value === undefined || !/\.gguf$/iu.test(value)) return undefined;
  const path = value.startsWith('~/') ? join(homedir(), value.slice(2)) : resolve(value);
  if (!isAbsolute(path) || !existsSync(path) || !statSync(path).isFile()) throw new Error(`--deep-base: no GGUF file at ${path}.`);
  return path;
}
const deepGguf = ggufPath(deepBase);
if (deepBase !== undefined && deepGguf === undefined && !TAG.test(deepBase)) throw new Error('--deep-base must be an Ollama model tag or a .gguf file.');
/**
 * FROM lines for a local GGUF. Qwen3-Coder writes tool calls in its own XML
 * format, so Ollama needs its built-in renderer and parser for that family.
 */
function ggufFrom(path) {
  const coder = /qwen3-coder/iu.test(basename(path));
  return [`FROM ${path}`, ...(coder ? ['RENDERER qwen3-coder', 'PARSER qwen3-coder'] : [])].join('\n');
}

/** The FROM tag of a Modelfile. */
function baseOf(text) {
  const line = text.split('\n').find(row => row.startsWith('FROM '));
  if (!line) throw new Error('Modelfile without FROM.');
  return line.slice('FROM '.length).trim();
}

/** Installed model names, without the default ":latest" tag. */
function installed() {
  const out = execFileSync('ollama', ['list'], { encoding: 'utf8' });
  return new Set(out.split('\n').slice(1).map(row => row.split(/\s+/u)[0]).filter(Boolean).map(name => name.replace(/:latest$/u, '')));
}

const have = dryRun ? new Set() : installed();
const work = mkdtempSync(join(tmpdir(), 'vyom-modelfiles-'));
try {
  for (const name of only ? [only] : MODELS) {
    let text = readFileSync(join(here, `${name}.Modelfile`), 'utf8');
    if (name === 'vyom-deep' && deepGguf) text = text.replace(/^FROM .*$/mu, ggufFrom(deepGguf));
    else if (name === 'vyom-deep' && deepBase) text = text.replace(/^FROM .*$/mu, `FROM ${deepBase}`);
    const base = baseOf(text);
    if (dryRun) {
      console.log(`ollama create ${name} -f <${name}.Modelfile, FROM ${base}>`);
      continue;
    }
    if (!base.startsWith('/') && !have.has(base.replace(/:latest$/u, ''))) {
      console.log(`skip ${name}: ${base} is not installed. Run "ollama pull ${base}" first.`);
      continue;
    }
    const file = join(work, `${name}.Modelfile`);
    writeFileSync(file, text);
    const result = spawnSync('ollama', ['create', name, '-f', file], { stdio: 'inherit' });
    if (result.status !== 0) throw new Error(`ollama create ${name} failed.`);
    console.log(`created ${name} (FROM ${base})`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
