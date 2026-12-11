/** mac_apps (desks Sandesh, Samay, Kala): Notes, Contacts, Music, Photos; reads free, a new note and playback approved, nothing edited or deleted, model text never spliced into scripts. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAC_APPS_SCRIPTS, MacApps } from '../src/connectors/mac/apps.ts';
import type { MacAppsAction, MacAppsResult } from '../src/core/mac-apps.ts';
import type { ActionProposal } from '../src/tools/actions/index.ts';
import { ToolFailure, ToolRegistry } from '../src/tools/contracts.ts';
import {
  actionFor, describeMacAppsAction, MAX_CONTACT_FIELDS, MAX_CONTACTS, MAX_NOTE_CHARS, MAX_PHOTOS, registerMacAppsTool,
} from '../src/tools/mac-apps/index.ts';

const signal = new AbortController().signal;
const NOTE_ID = 'x-coredata://ABC-123/ICNote/p42';

function setup(approve: boolean, answer: (action: MacAppsAction) => MacAppsResult = () => ({ detail: 'ok' })) {
  const asked: ActionProposal[] = [];
  const performed: MacAppsAction[] = [];
  const registry = new ToolRegistry();
  registerMacAppsTool(
    registry,
    { async perform(action) { performed.push(action); return answer(action); } },
    { async request(action) { asked.push(action); return approve; } },
  );
  return { tool: registry.get('mac_apps')!, asked, performed };
}

test('notes, contacts, now playing and photo metadata are read without approval; secret-looking note lines are hidden', async () => {
  const { tool, asked } = setup(false, action => {
    switch (action.kind) {
      case 'notes_search': return { detail: '1 note.', notes: [{ id: NOTE_ID, title: 'Wifi', folder: 'Notes', modified: '2026-12-01T10:00', snippet: 'Ghar ka wifi\npassword: hunter2' }], total: 1 };
      case 'notes_read': return { detail: 'ok', note: { id: NOTE_ID, title: 'Wifi', folder: 'Notes', modified: '2026-12-01T10:00', body: 'Ghar ka wifi\npassword: hunter2\nRouter in the hall' } };
      case 'contacts_search': return { detail: '1 contact.', contacts: [{ name: 'Riya Sharma', organization: '', phones: [{ label: 'mobile', value: '+91 98765 43210' }], emails: [], birthday: '--04-12' }], total: 1 };
      case 'music_now_playing': return { detail: 'Playing.', track: { state: 'playing', name: 'Kun Faya Kun', artist: 'A. R. Rahman' } };
      case 'photos_albums': return { detail: '1 album.', albums: [{ name: 'Goa 2026', count: 212 }], total: 1 };
      default: return { detail: 'ok', photos: [{ name: '', filename: 'IMG_0001.HEIC', date: '2026-12-10T18:30', favorite: true, width: 4032, height: 3024 }], total: 1 };
    }
  });
  const search = await tool.run({ action: 'notes_search', query: 'wifi' }, signal) as { status: string; notes: { snippet: string }[] };
  assert.equal(search.status, 'done');
  assert.ok(!search.notes[0]!.snippet.includes('hunter2'));
  const read = await tool.run({ action: 'notes_read', id: NOTE_ID }, signal) as { note: { body: string } };
  assert.ok(!read.note.body.includes('hunter2'));
  assert.match(read.note.body, /Router in the hall/u);
  const contacts = await tool.run({ action: 'contacts_search', query: 'Riya' }, signal) as { contacts: { birthday: string; phones: unknown[] }[] };
  assert.equal(contacts.contacts[0]!.birthday, '--04-12');
  assert.equal(contacts.contacts[0]!.phones.length, 1);
  const playing = await tool.run({ action: 'music_now_playing' }, signal) as { track: { name: string } };
  assert.equal(playing.track.name, 'Kun Faya Kun');
  const albums = await tool.run({ action: 'photos_albums' }, signal) as { albums: { count: number }[] };
  assert.equal(albums.albums[0]!.count, 212);
  const recent = await tool.run({ action: 'photos_recent', album: 'Goa 2026', limit: 5 }, signal) as { photos: { filename: string }[] };
  assert.equal(recent.photos[0]!.filename, 'IMG_0001.HEIC');
  assert.equal(asked.length, 0, 'reading never asks, even when the owner would say no');
});

test('a new note is shown and approved first, and a rejected note is never created', async () => {
  const yes = setup(true);
  const done = await yes.tool.run({ action: 'notes_create', title: 'Kal ki list', body: 'Doodh\nSabzi', folder: 'Ghar' }, signal) as Record<string, unknown>;
  assert.equal(done.status, 'done');
  assert.equal(yes.asked.length, 1);
  assert.equal(yes.asked[0]!.kind, 'system');
  assert.match((yes.asked[0] as { detail: string }).detail, /new note in "Ghar" to Notes, titled "Kal ki list":\nDoodh\nSabzi/u);
  assert.deepEqual(yes.performed, [{ kind: 'notes_create', title: 'Kal ki list', body: 'Doodh\nSabzi', folder: 'Ghar' }]);
  const no = setup(false);
  const rejected = await no.tool.run({ action: 'notes_create', title: 'x', body: 'y' }, signal) as Record<string, unknown>;
  assert.equal(rejected.status, 'rejected');
  assert.equal(no.performed.length, 0);
});

test('every playback change asks like mac_control, and a rejected one never reaches Music', async () => {
  for (const input of [{ action: 'music_play', query: 'Arijit', match: 'artist' }, { action: 'music_play' }, { action: 'music_pause' }, { action: 'music_next' }, { action: 'music_previous' }]) {
    const no = setup(false);
    const result = await no.tool.run(input, signal) as Record<string, unknown>;
    assert.equal(result.status, 'rejected', input.action);
    assert.equal(no.asked.length, 1);
    assert.equal(no.performed.length, 0, `${input.action} did nothing without approval`);
  }
  const yes = setup(true);
  await yes.tool.run({ action: 'music_play', query: 'Lofi', match: 'playlist' }, signal);
  assert.deepEqual(yes.performed, [{ kind: 'music_play', match: 'playlist', query: 'Lofi' }]);
  assert.match((yes.asked[0] as { detail: string }).detail, /first playlist in your library matching "Lofi"/u);
});

test('output is bounded and truncation is reported; unexpected fields from the app are dropped', async () => {
  const phones = Array.from({ length: 20 }, (_, i) => ({ label: 'mobile', value: `+91 9${String(i).padStart(9, '0')}`, secret: 'x' }));
  const many = setup(true, action => {
    if (action.kind === 'contacts_search') return { detail: 'many', contacts: Array.from({ length: 40 }, (_, i) => ({ name: `Amit ${i}`, organization: '', phones, emails: [], birthday: '', note: 'private' })), total: 40 };
    if (action.kind === 'photos_recent') return { detail: 'many', photos: Array.from({ length: 100 }, () => ({ name: 'p', filename: 'f.jpg', date: '2026-12-01T10:00', favorite: false, width: 1, height: 1, location: 'home' })), total: 9_000 };
    return { detail: 'ok', note: { id: NOTE_ID, title: 'Long', folder: 'Notes', modified: '', body: 'a'.repeat(MAX_NOTE_CHARS + 500) } };
  });
  const contacts = await many.tool.run({ action: 'contacts_search', query: 'Amit', limit: MAX_CONTACTS }, signal) as { contacts: Record<string, unknown>[]; more: number; truncated: boolean };
  assert.equal(contacts.contacts.length, MAX_CONTACTS);
  assert.equal(contacts.more, 40 - MAX_CONTACTS);
  assert.equal(contacts.truncated, true);
  assert.equal((contacts.contacts[0]!.phones as unknown[]).length, MAX_CONTACT_FIELDS);
  assert.equal(contacts.contacts[0]!.note, undefined);
  assert.ok(!JSON.stringify(contacts).includes('secret'));
  const photos = await many.tool.run({ action: 'photos_recent' }, signal) as { photos: Record<string, unknown>[]; more: number };
  assert.equal(photos.photos.length, 10, 'default limit');
  assert.equal(photos.more, 9_000 - 10);
  assert.equal(photos.photos[0]!.location, undefined, 'no location reaches the model');
  const read = await many.tool.run({ action: 'notes_read', id: NOTE_ID }, signal) as { note: { body: string; truncated?: boolean } };
  assert.equal(read.note.body.length, MAX_NOTE_CHARS);
  assert.equal(read.note.truncated, true);
});

test('input is checked: no edit or delete, limits per action, a real note id', () => {
  const { tool } = setup(true);
  const error = (value: unknown) => tool.inputError?.(value);
  assert.match(error({ action: 'notes_delete', id: NOTE_ID }) ?? '', /no editing or deleting/u);
  assert.match(error({ action: 'notes_create', title: 't', body: 'b', id: NOTE_ID, overwrite: true }) ?? '', /cannot be edited or deleted/u);
  assert.match(error({ action: 'notes_read', id: '"); Application("Notes").notes[0].delete(); ("' }) ?? '', /needs id/u);
  assert.match(error({ action: 'notes_create', title: 'one\ntwo', body: 'b' }) ?? '', /one line/u);
  assert.match(error({ action: 'notes_create', title: 't', body: '   ' }) ?? '', /needs body/u);
  assert.match(error({ action: 'contacts_search' }) ?? '', /needs query/u);
  assert.match(error({ action: 'contacts_search', query: 'a', limit: 11 }) ?? '', /limit must be 1–10/u);
  assert.match(error({ action: 'photos_recent', limit: MAX_PHOTOS + 1 }) ?? '', /limit must be 1–25/u);
  assert.match(error({ action: 'music_pause', limit: 3 }) ?? '', /limit is only for/u);
  assert.match(error({ action: 'music_play', query: 'x', match: 'genre' }) ?? '', /match is only for music_play/u);
  assert.match(error({ action: 'photos_albums', album: 'x' }) ?? '', /album is only for photos_recent/u);
  assert.equal(error({ action: 'notes_search' }), undefined);
  assert.equal(error({ action: 'music_play', query: 'Tum Hi Ho' }), undefined);
  assert.deepEqual(actionFor({ action: 'music_play', query: ' Tum Hi Ho ' }), { kind: 'music_play', match: 'song', query: 'Tum Hi Ho' });
  assert.deepEqual(actionFor({ action: 'contacts_search', query: 'Riya' }), { kind: 'contacts_search', query: 'Riya', limit: 5 });
  assert.equal(describeMacAppsAction({ kind: 'music_pause' }), 'Pause Music');
  assert.ok(!/delete|export|edit/u.test(JSON.stringify(tool.parameters)), 'the schema offers no edit, export or delete');
});

test('the Mac connector passes the request as one JSON argument, never inside a script, and no script edits, deletes or exports', async () => {
  const calls: { script: string; args: readonly string[] }[] = [];
  const apps = new MacApps(async (script, args) => {
    calls.push({ script, args });
    if (script.includes('folder.notes.push')) return '{"folder":"Notes"}';
    if (script.includes("Application('Contacts')")) return '{"contacts":[],"total":0}';
    if (script.includes('app.search(')) return 'null';
    if (script.includes('nowPlaying(')) return '{"state":"paused","name":"Song"}';
    if (script.includes('notes.byId')) return 'null';
    return '{"notes":[],"total":0}';
  });
  const title = '"); Application("Notes").notes[0].delete(); ("';
  const created = await apps.perform({ kind: 'notes_create', title, body: '<script>x</script>' }, signal);
  assert.match(created.detail, /Added the note/u);
  assert.ok(!calls[0]!.script.includes(title), 'model text never enters the script');
  assert.deepEqual(JSON.parse(calls[0]!.args[0]!), { kind: 'notes_create', title, body: '<script>x</script>' });
  const query = "'); Application('Music').delete(); ('";
  const missing = await apps.perform({ kind: 'music_play', query, match: 'song' }, signal);
  assert.match(missing.detail, /Nothing in the Music library/u);
  assert.ok(!calls[1]!.script.includes(query));
  assert.equal((await apps.perform({ kind: 'notes_read', id: NOTE_ID }, signal)).note, undefined);
  assert.equal((await apps.perform({ kind: 'contacts_search', query: 'Riya', limit: 5 }, signal)).contacts?.length, 0);
  assert.equal((await apps.perform({ kind: 'music_pause' }, signal)).track?.state, 'paused');
  for (const script of MAC_APPS_SCRIPTS) {
    assert.doesNotThrow(() => new Function(script), 'every script is valid JavaScript');
    assert.ok(!/\.(?:delete|close|duplicate|export|move|import)\s*\(|\bsave\b/u.test(script), 'no script edits, deletes or exports');
  }
  const broken = new MacApps(async () => 'not json');
  await assert.rejects(broken.perform({ kind: 'photos_albums', limit: 5 }, signal), (error: unknown) => error instanceof Error && !(error instanceof ToolFailure));
});

test('an app failure becomes a safe tool error that names the permission to allow', async () => {
  const registry = new ToolRegistry();
  registerMacAppsTool(registry, { async perform() { throw new Error('/Users/someone/secret path -1743'); } }, { async request() { return true; } });
  await assert.rejects(registry.get('mac_apps')!.run({ action: 'contacts_search', query: 'Riya' }, signal), (error: unknown) =>
    error instanceof ToolFailure && /Automation \(Contacts\)/u.test(error.message) && !error.message.includes('/Users/'));
});
