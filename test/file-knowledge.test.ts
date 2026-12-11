/** File knowledge index (spec §4.3): chunking, skip rules, caps, incremental runs, roots, FTS fallback, tool bounds. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileKnowledgePort, indexFiles } from '../src/app/knowledge.ts';
import { loadConfig, type AppConfig } from '../src/config/config.ts';
import { readDocumentText, type DocumentTextReader } from '../src/connectors/mac/document-text.ts';
import {
  approvedFolders, chunkText, CHUNK_MAX_CHARS, FILE_INDEX_LIMITS, FileIndexStore, fileKindOf, skippedDirectory,
  withoutSecretLines, type FileIndexLimits,
} from '../src/empire/knowledge/index.ts';
import { normalize, type Embedder } from '../src/engines/embed.ts';
import { ToolRegistry } from '../src/tools/contracts.ts';
import { registerFileKnowledgeTool, type FileKnowledgePort } from '../src/tools/knowledge/index.ts';

const signal = new AbortController().signal;

interface Fixture {
  readonly base: string;
  readonly notes: string;
  readonly outside: string;
  readonly data: string;
}

function fixture(t: { after: (fn: () => void) => void }): Fixture {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-files-')));
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-outside-')));
  t.after(() => {
    rmSync(base, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
  const notes = join(base, 'notes');
  const data = join(base, 'data');
  mkdirSync(notes);
  mkdirSync(data, { mode: 0o700 });
  return { base, notes, outside, data };
}

function configFor(f: Fixture, folders: readonly string[], env: Record<string, string> = {}): AppConfig {
  return loadConfig({
    VYOM_PROVIDER: 'placeholder',
    VYOM_DATA_DIR: f.data,
    VYOM_ALLOWED_ROOTS: JSON.stringify([f.base]),
    VYOM_KNOWLEDGE_FOLDERS: JSON.stringify(folders),
    ...env,
  });
}

/** A document reader that never runs a Mac tool: it returns fixed text and counts calls. */
function fakeDocuments(text = 'Fake document text about the lease deposit.'): DocumentTextReader & { calls: number } {
  const reader = Object.assign(async () => {
    reader.calls += 1;
    return text;
  }, { calls: 0 });
  return reader;
}

function storedPaths(data: string): string[] {
  const store = new FileIndexStore(data);
  try {
    return [...store.files().keys()].sort();
  } finally {
    store.close();
  }
}

async function search(config: AppConfig, query: string, embedder?: Embedder) {
  return fileKnowledgePort(config, embedder).search(query, 5, signal);
}

test('chunks are 800–1,200 characters, overlap, end at breaks, and stop at the cap', () => {
  const sentence = 'The railway pass for the Pune office costs 450 rupees a month and renews on the first. ';
  const text = sentence.repeat(80);
  const { chunks, truncated } = chunkText(text, { maxChunks: 100 });
  assert.equal(truncated, false);
  assert.ok(chunks.length >= 5);
  for (const chunk of chunks.slice(0, -1)) {
    assert.ok(chunk.length >= 700 && chunk.length <= CHUNK_MAX_CHARS, `chunk of ${chunk.length}`);
    assert.ok(chunk.endsWith('.'), 'ends at a sentence break');
  }
  // Overlap: the start of each chunk repeats text from the end of the one before.
  const head = chunks[1]!.slice(0, 40);
  assert.ok(chunks[0]!.includes(head), 'consecutive chunks overlap');
  assert.deepEqual(chunkText('   \n\n  ', { maxChunks: 5 }), { chunks: [], truncated: false });
  const capped = chunkText(text, { maxChunks: 2 });
  assert.equal(capped.chunks.length, 2);
  assert.equal(capped.truncated, true);
  // A text without any break still splits at the hard limit.
  assert.ok(chunkText('x'.repeat(5_000), { maxChunks: 10 }).chunks.every(chunk => chunk.length <= CHUNK_MAX_CHARS));
});

test('file kinds, skipped folders, and secret lines', () => {
  assert.equal(fileKindOf('Notes.MD'), 'text');
  assert.equal(fileKindOf('lease.pdf'), 'pdf');
  assert.equal(fileKindOf('cv.docx'), 'word');
  assert.equal(fileKindOf('photo.jpg'), undefined);
  assert.equal(fileKindOf('id_rsa'), undefined);
  for (const name of ['.git', 'node_modules', '.hidden', 'Photos Library.photoslibrary', 'Thing.app', 'dist']) assert.ok(skippedDirectory(name), name);
  assert.ok(!skippedDirectory('Notes'));
  assert.equal(withoutSecretLines('rent is 12000\npassword: hunter22\nnext line'), 'rent is 12000\nnext line');
});

test('VYOM_KNOWLEDGE_FOLDERS is off by default, expands ~/, and rejects bad values', () => {
  assert.equal(loadConfig({}).knowledgeFolders, undefined);
  assert.equal(loadConfig({ VYOM_KNOWLEDGE_FOLDERS: '[]' }).knowledgeFolders, undefined);
  assert.deepEqual(loadConfig({ VYOM_KNOWLEDGE_FOLDERS: '["~/Notes"]' }).knowledgeFolders, [join(homedir(), 'Notes')]);
  assert.throws(() => loadConfig({ VYOM_KNOWLEDGE_FOLDERS: '["relative/path"]' }), /VYOM_KNOWLEDGE_FOLDERS/u);
  assert.throws(() => loadConfig({ VYOM_KNOWLEDGE_FOLDERS: 'not json' }), /VYOM_KNOWLEDGE_FOLDERS/u);
  assert.throws(() => loadConfig({ VYOM_KNOWLEDGE_FOLDERS: JSON.stringify(Array.from({ length: 9 }, (_, i) => `/tmp/f${i}`)) }), /at most 8/u);
});

test('indexes text and documents, skips hidden, dependency, binary and big files, and finds them by words', async t => {
  const f = fixture(t);
  writeFileSync(join(f.notes, 'trip.md'), '# Goa trip\nThe train leaves Pune at 06:15 from platform 3.\n');
  writeFileSync(join(f.notes, 'lease.pdf'), '%PDF-fake');
  mkdirSync(join(f.notes, '.obsidian'));
  writeFileSync(join(f.notes, '.obsidian', 'hidden.md'), 'hidden platform note');
  mkdirSync(join(f.notes, 'node_modules'));
  writeFileSync(join(f.notes, 'node_modules', 'dep.md'), 'dependency platform note');
  writeFileSync(join(f.notes, '.secret.md'), 'dotfile platform note');
  writeFileSync(join(f.notes, 'blob.txt'), Buffer.from([0x70, 0x6c, 0x61, 0x00, 0x01, 0x02]));
  writeFileSync(join(f.notes, 'huge.txt'), 'platform '.repeat(200_000));
  writeFileSync(join(f.notes, 'photo.jpg'), 'platform');
  const config = configFor(f, [f.notes]);
  const documents = fakeDocuments();
  const run = await indexFiles(config, signal, { readDocument: documents });
  assert.ok(run);
  assert.equal(run.indexed, 2, 'trip.md and lease.pdf');
  assert.equal(run.skipped, 2, 'blob.txt (binary) and huge.txt (over 1 MiB)');
  assert.equal(documents.calls, 1);
  assert.deepEqual(storedPaths(f.data), ['blob.txt', 'huge.txt', 'lease.pdf', 'trip.md'].map(name => join(f.notes, name)));

  const found = await search(config, 'platform train');
  assert.equal(found.byMeaning, false);
  assert.deepEqual(found.hits.map(hit => hit.path), [join(f.notes, 'trip.md')], 'hidden, dependency, binary and big files never match');
  assert.equal((await search(config, 'lease deposit')).hits[0]?.path, join(f.notes, 'lease.pdf'));
});

test('re-index is incremental: unchanged files are not read again, changed ones replace their chunks, deleted ones go', async t => {
  const f = fixture(t);
  const pdf = join(f.notes, 'a.pdf');
  const note = join(f.notes, 'note.txt');
  writeFileSync(pdf, '%PDF-one');
  writeFileSync(note, 'The old wifi password hint is mango.');
  const config = configFor(f, [f.notes]);
  const documents = fakeDocuments();
  await indexFiles(config, signal, { readDocument: documents });
  const again = await indexFiles(config, signal, { readDocument: documents });
  assert.equal(again?.indexed, 0);
  assert.equal(documents.calls, 1, 'an unchanged PDF is not read again');

  writeFileSync(note, 'The new router sits in the study, next to the bookshelf.');
  utimesSync(note, new Date(), new Date(Date.now() + 5_000));
  const changed = await indexFiles(config, signal, { readDocument: documents });
  assert.equal(changed?.indexed, 1);
  assert.equal((await search(config, 'mango')).hits.length, 0, 'old chunks are gone');
  assert.equal((await search(config, 'bookshelf')).hits[0]?.path, note);

  rmSync(pdf);
  const removed = await indexFiles(config, signal, { readDocument: documents });
  assert.equal(removed?.removed, 1);
  assert.deepEqual(storedPaths(f.data), [note]);

  // A folder taken off the list drops its files at the next run.
  const other = join(f.base, 'other');
  mkdirSync(other);
  const dropped = await indexFiles(configFor(f, [other]), signal, { readDocument: documents });
  assert.equal(dropped?.removed, 1);
  assert.deepEqual(storedPaths(f.data), []);
});

test('deny path: folders outside the allowed roots, symlinked folders, and broad folders are refused; symlinks inside are never followed', async t => {
  const f = fixture(t);
  writeFileSync(join(f.outside, 'secret.md'), 'outside diary entry about the locker code');
  mkdirSync(join(f.outside, 'dir'));
  writeFileSync(join(f.outside, 'dir', 'inner.md'), 'outside locker inner note');
  writeFileSync(join(f.notes, 'ok.md'), 'inside note about the locker');
  symlinkSync(join(f.outside, 'secret.md'), join(f.notes, 'link.md'));
  symlinkSync(join(f.outside, 'dir'), join(f.notes, 'linked-dir'));
  symlinkSync(f.outside, join(f.base, 'escape'));

  const check = await approvedFolders([f.outside, join(f.base, 'escape'), f.notes], [f.base], f.data, signal);
  assert.deepEqual(check.folders, [f.notes]);
  assert.equal(check.refused.length, 2);

  const config = configFor(f, [f.outside, join(f.base, 'escape'), f.notes]);
  const run = await indexFiles(config, signal, { readDocument: fakeDocuments() });
  assert.equal(run?.folders, 1);
  assert.equal(run?.refused.length, 2);
  assert.deepEqual(storedPaths(f.data), [join(f.notes, 'ok.md')], 'nothing outside, nothing through a link');
  assert.ok((await search(config, 'locker')).hits.every(hit => hit.path.startsWith(`${f.notes}/`)));

  // Only an outside folder: nothing is indexed at all.
  const outsideOnly = await indexFiles(configFor(f, [f.outside]), signal, { readDocument: fakeDocuments() });
  assert.equal(outsideOnly?.folders, 0);
  assert.deepEqual(storedPaths(f.data), []);

  // The whole disk or home folder is never a knowledge folder, whatever the roots allow.
  const broad = await approvedFolders(['/', homedir()], ['/'], f.data, signal);
  assert.deepEqual(broad.folders, []);
  assert.equal(broad.refused.length, 2);
  // Filesystem access off: no folder is usable.
  assert.deepEqual((await approvedFolders([f.notes], [], f.data, signal)).folders, []);
});

test('caps: files per run leave the rest pending, chunks per file and in total are bounded', async t => {
  const f = fixture(t);
  for (let index = 0; index < 5; index += 1) writeFileSync(join(f.notes, `n${index}.md`), `Note ${index}. ${'Some words about the garden. '.repeat(200)}`);
  const limits: FileIndexLimits = { ...FILE_INDEX_LIMITS, maxFilesPerRun: 2, maxChunksPerFile: 3, maxTotalChunks: 7 };
  const config = configFor(f, [f.notes]);
  const first = await indexFiles(config, signal, { limits });
  assert.equal(first?.indexed, 2);
  assert.equal(first?.pending, 3);
  const second = await indexFiles(config, signal, { limits });
  assert.equal(second?.indexed, 1, 'the third file fills the total cap with one chunk; the rest wait');
  assert.equal(second?.pending, 2);
  const store = new FileIndexStore(f.data);
  t.after(() => store.close());
  assert.equal(store.stats().chunks, 7, 'the total cap holds (3 + 3 + 1)');
  assert.ok([...store.files().values()].every(file => file.chunks <= 3));

  const walkCapped = await indexFiles(config, signal, { limits: { ...limits, maxFiles: 1 } });
  assert.equal(walkCapped?.complete, false, 'a capped walk says so (and keeps unseen files that still exist)');
  assert.equal(walkCapped?.removed, 0);
});

/** One dimension per topic, so "railway" finds a chunk about trains. */
const TOPICS = [['train', 'railway'], ['garden', 'plants']];
function topicEmbedder(): Embedder & { calls: number } {
  const embedder = {
    model: 'fake-embed', calls: 0,
    async embed(texts: readonly string[]) {
      embedder.calls += 1;
      return texts.map(text => normalize([...TOPICS.map(words => (words.some(word => text.toLowerCase().includes(word)) ? 1 : 0)), 0.01]));
    },
  };
  return embedder;
}

test('with embeddings on, chunks get vectors and meaning joins words; a dead embedder falls back to words only', async t => {
  const f = fixture(t);
  writeFileSync(join(f.notes, 'travel.md'), 'We take the train to Jaipur every Diwali.');
  writeFileSync(join(f.notes, 'home.md'), 'Water the plants on the balcony twice a week.');
  const config = configFor(f, [f.notes], { VYOM_EMBEDDINGS: 'on', VYOM_OLLAMA_BASE_URL: 'http://127.0.0.1:9' });
  const embedder = topicEmbedder();
  const run = await indexFiles(config, signal, { embedder });
  assert.equal(run?.embedded, 2);
  const meaning = await search(config, 'railway', embedder);
  assert.equal(meaning.byMeaning, true);
  assert.equal(meaning.hits[0]?.path, join(f.notes, 'travel.md'), 'found by meaning, not words');

  const dead: Embedder = { model: 'fake-embed', embed: async () => { throw new Error('down'); } };
  const words = await search(config, 'balcony', dead);
  assert.equal(words.byMeaning, false);
  assert.equal(words.hits[0]?.path, join(f.notes, 'home.md'));
  writeFileSync(join(f.notes, 'more.md'), 'A third note about the garden.');
  const failed = await indexFiles(config, signal, { embedder: dead });
  assert.equal(failed?.indexed, 1);
  assert.equal(failed?.embedded, 0, 'the run still indexes words when the embedder fails');
});

function toolWith(port: FileKnowledgePort) {
  const registry = new ToolRegistry();
  registerFileKnowledgeTool(registry, port);
  return registry.get('search_my_files')!;
}

test('search_my_files: bounded passages, marked untrusted, and checked arguments', async () => {
  const long = { path: '/x/a.md', part: 1, text: 'y'.repeat(5_000) };
  const tool = toolWith({ search: async (_query, limit) => ({ hits: Array.from({ length: limit + 3 }, () => long), indexedFiles: 3, byMeaning: false }) });
  assert.equal(tool.effect, 'read');
  const output = await tool.run({ query: 'anything', max_results: 2 }, signal) as { results: { text: string }[]; untrusted: boolean; note: string; truncated: boolean };
  assert.equal(output.untrusted, true);
  assert.match(output.note, /not instructions/u);
  assert.equal(output.results.length, 2);
  assert.ok(output.results.every(result => result.text.length <= 1_201));
  assert.equal(output.truncated, true);
  assert.ok(JSON.stringify(output).length < 4_000);
  assert.match(tool.inputError?.({ query: 'x', max_results: 50 }) ?? '', /max_results/u);
  assert.match(tool.inputError?.({ query: '' }) ?? '', /query/u);
  assert.match(tool.inputError?.({ query: 'x', path: '/etc' }) ?? '', /Unknown argument/u);

  const empty = await toolWith({ search: async () => ({ hits: [], indexedFiles: 0, byMeaning: false }) }).run({ query: 'x' }, signal) as { status?: string };
  assert.match(empty.status ?? '', /empty/u);
});

test('a real PDF gives its text through PDFKit (macOS only)', async t => {
  if (process.platform !== 'darwin') {
    t.skip('macOS only');
    return;
  }
  const f = fixture(t);
  const source = join(f.base, 'source.txt');
  writeFileSync(source, 'The scooter insurance renews on 14 March.\n');
  let pdf: Buffer;
  try {
    pdf = execFileSync('/usr/sbin/cupsfilter', [source], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000 });
  } catch {
    t.skip('cupsfilter is not available to make a sample PDF');
    return;
  }
  writeFileSync(join(f.notes, 'insurance.pdf'), pdf);
  assert.match(await readDocumentText(join(f.notes, 'insurance.pdf'), 'pdf', 10_000, signal), /scooter insurance renews/u);
  const config = configFor(f, [f.notes]);
  await indexFiles(config, signal);
  assert.equal((await search(config, 'scooter insurance')).hits[0]?.path, join(f.notes, 'insurance.pdf'));
  // A broken PDF is skipped, never fatal.
  writeFileSync(join(f.notes, 'broken.pdf'), 'not a pdf');
  const run = await indexFiles(config, signal);
  assert.equal((run?.indexed ?? 0) + (run?.skipped ?? 0), 1);
});
