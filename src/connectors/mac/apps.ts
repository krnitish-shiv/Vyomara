/**
 * Notes, Contacts, Music and Photos through the Mac's own apps (JavaScript for
 * Automation via osascript). The request goes in as one JSON argument and is
 * parsed inside the script: nothing the model wrote is ever spliced into
 * script text. No script here edits or deletes a note, changes a contact, or
 * exports or deletes a photo. macOS asks the owner once per app for
 * Automation access.
 */
import type { MacAppsAction, MacAppsPort, MacAppsResult, Note, NoteSummary, NowPlaying, ContactCard, PhotoAlbum, PhotoItem } from '../../core/mac-apps.ts';
import { runJxa, type RunJxa } from './planner.ts';

/** Notes looked at per search (each needs its text read); the tool trims further. */
const NOTE_SCAN = 120;
const SNIPPET_CHARS = 240;
/** Characters of one note read from Notes; the tool trims further. */
const NOTE_CHARS = 20_000;
const CONTACT_FIELDS = 5;
const ALBUM_SCAN = 500;

const PRELUDE = `
function pad(n) { return (n < 10 ? '0' : '') + n; }
function text(v) { return v === null || v === undefined ? '' : String(v); }
function local(d) { return d ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : ''; }
function newestFirst(a, b) { return a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0; }
`;

const NOTES_SEARCH = `${PRELUDE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Notes');
  var q = text(req.query).toLowerCase();
  var all = q ? app.notes.whose({ _or: [{ name: { _contains: req.query } }, { plaintext: { _contains: req.query } }] })() : app.notes();
  var n = Math.min(all.length, ${NOTE_SCAN});
  var out = [];
  for (var i = 0; i < n; i++) {
    var note = all[i];
    var folder = '';
    try { folder = text(note.container().name()); } catch (e) {}
    if (folder === 'Recently Deleted') continue;
    var body = text(note.plaintext());
    var at = q ? Math.max(0, body.toLowerCase().indexOf(q) - 60) : 0;
    out.push({ id: text(note.id()), title: text(note.name()), folder: folder, modified: local(note.modificationDate()), snippet: body.slice(at, at + ${SNIPPET_CHARS}) });
  }
  out.sort(newestFirst);
  return JSON.stringify({ notes: out.slice(0, req.limit), total: all.length });
}`;

const NOTES_READ = `${PRELUDE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var note = Application('Notes').notes.byId(req.id);
  var title;
  try { title = text(note.name()); } catch (e) { return JSON.stringify(null); }
  var folder = '';
  try { folder = text(note.container().name()); } catch (e) {}
  return JSON.stringify({ id: text(note.id()), title: title, folder: folder, modified: local(note.modificationDate()), body: text(note.plaintext()).slice(0, ${NOTE_CHARS}) });
}`;

/** Adds one new note; the title and body are escaped to HTML inside the script. Never edits or deletes. */
const NOTES_CREATE = `${PRELUDE}
function esc(s) { return text(s).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;'); }
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Notes');
  var folder;
  if (req.folder) {
    var found = app.folders.whose({ name: req.folder })();
    if (found.length === 0) throw new Error('No Notes folder with that name');
    folder = found[0];
  } else {
    folder = app.defaultAccount().defaultFolder();
  }
  var lines = esc(req.body).split('\\n').map(function (line) { return '<div>' + (line === '' ? '<br>' : line) + '</div>'; });
  var note = app.Note({ body: '<div><h1>' + esc(req.title) + '</h1></div>' + lines.join('') });
  folder.notes.push(note);
  return JSON.stringify({ folder: text(folder.name()) });
}`;

const CONTACTS_SEARCH = `
function pad(n) { return (n < 10 ? '0' : '') + n; }
function text(v) { return v === null || v === undefined ? '' : String(v); }
function label(v) { var l = text(v); return l.indexOf('_$!<') === 0 ? l.slice(4, -4).toLowerCase() : l; }
function field(f) { return { label: label(f.label()), value: text(f.value()) }; }
function birthday(d) {
  if (!d) return '';
  var md = pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  return d.getFullYear() <= 1604 ? '--' + md : d.getFullYear() + '-' + md;
}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var people = Application('Contacts').people.whose({ name: { _contains: req.query } })();
  var out = [];
  for (var i = 0; i < people.length && out.length < req.limit; i++) {
    var p = people[i];
    out.push({ name: text(p.name()), organization: text(p.organization()), phones: p.phones().slice(0, ${CONTACT_FIELDS}).map(field), emails: p.emails().slice(0, ${CONTACT_FIELDS}).map(field), birthday: birthday(p.birthDate()) });
  }
  return JSON.stringify({ contacts: out, total: people.length });
}`;

const MUSIC_STATE = `
function text(v) { return v === null || v === undefined ? '' : String(v); }
function nowPlaying(app) {
  if (!app.running()) return { state: 'stopped' };
  var out = { state: text(app.playerState()) };
  if (out.state === 'stopped') return out;
  try {
    var t = app.currentTrack;
    out.name = text(t.name());
    out.artist = text(t.artist());
    out.album = text(t.album());
    out.durationSeconds = Math.round(Number(t.duration()) || 0);
    out.positionSeconds = Math.round(Number(app.playerPosition()) || 0);
  } catch (e) {}
  return out;
}
`;

const MUSIC_NOW = `${MUSIC_STATE}
function run() { return JSON.stringify(nowPlaying(Application('Music'))); }`;

/** Play/resume, pause, next, previous: the only things these scripts change. */
const MUSIC_CONTROL = `${MUSIC_STATE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Music');
  if (req.kind === 'music_pause') { if (app.running()) app.pause(); }
  else if (req.kind === 'music_next') app.nextTrack();
  else if (req.kind === 'music_previous') app.previousTrack();
  else app.play();
  delay(0.5);
  return JSON.stringify(nowPlaying(app));
}`;

/** Plays the first library match for a song, artist, album or playlist. */
const MUSIC_PLAY_SEARCH = `${MUSIC_STATE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Music');
  if (req.match === 'playlist') {
    var lists = app.playlists.whose({ name: { _contains: req.query } })();
    if (lists.length === 0) return JSON.stringify(null);
    lists[0].play();
    delay(0.5);
    var state = nowPlaying(app);
    state.playlist = text(lists[0].name());
    return JSON.stringify({ track: state, total: lists.length });
  }
  var only = req.match === 'artist' ? 'artists' : req.match === 'album' ? 'albums' : 'songs';
  var tracks = app.search(app.libraryPlaylists[0], { for: req.query, only: only });
  if (!tracks || tracks.length === 0) return JSON.stringify(null);
  tracks[0].play();
  delay(0.5);
  return JSON.stringify({ track: nowPlaying(app), total: tracks.length });
}`;

const PHOTOS_ALBUMS = `
function text(v) { return v === null || v === undefined ? '' : String(v); }
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Photos');
  var albums = app.albums();
  var q = text(req.query).toLowerCase();
  var out = [];
  var n = Math.min(albums.length, ${ALBUM_SCAN});
  for (var i = 0; i < n && out.length < req.limit; i++) {
    var name = text(albums[i].name());
    if (q && name.toLowerCase().indexOf(q) < 0) continue;
    var count = 0;
    try { count = albums[i].mediaItems.length; } catch (e) {}
    out.push({ name: name, count: count });
  }
  return JSON.stringify({ albums: out, total: albums.length });
}`;

/** Metadata only (name, file name, date, size, favourite); no location, no file is exported. */
const PHOTOS_RECENT = `
function pad(n) { return (n < 10 ? '0' : '') + n; }
function text(v) { return v === null || v === undefined ? '' : String(v); }
function local(d) { return d ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : ''; }
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Photos');
  var items = app.mediaItems;
  if (req.album) {
    var found = app.albums.whose({ name: req.album })();
    if (found.length === 0) return JSON.stringify(null);
    items = found[0].mediaItems;
  }
  var n = items.length;
  var out = [];
  for (var i = n - 1; i >= 0 && out.length < req.limit; i--) {
    var m = items[i];
    out.push({ name: text(m.name()), filename: text(m.filename()), date: local(m.date()), favorite: m.favorite() === true, width: Number(m.width()) || 0, height: Number(m.height()) || 0 });
  }
  out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  return JSON.stringify({ photos: out, total: n });
}`;

/** Every script this connector runs, for tests that check none of them edits or deletes. */
export const MAC_APPS_SCRIPTS: readonly string[] = [
  NOTES_SEARCH, NOTES_READ, NOTES_CREATE, CONTACTS_SEARCH, MUSIC_NOW, MUSIC_CONTROL, MUSIC_PLAY_SEARCH, PHOTOS_ALBUMS, PHOTOS_RECENT,
];

function parseJson<T>(text: string, app: string): T {
  try {
    return JSON.parse(text.trim()) as T;
  } catch {
    throw new Error(`${app} gave an answer Vyomara could not read.`);
  }
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

function playingLine(track: NowPlaying): string {
  if (track.state !== 'playing' && track.state !== 'paused') return 'Music is not playing anything.';
  const what = track.name ? `“${track.name}”${track.artist ? ` by ${track.artist}` : ''}` : 'a track';
  return `${track.state === 'playing' ? 'Playing' : 'Paused'}: ${what}.`;
}

export class MacApps implements MacAppsPort {
  readonly #run: RunJxa;

  constructor(run: RunJxa = runJxa) {
    this.#run = run;
  }

  async perform(action: MacAppsAction, signal: AbortSignal): Promise<MacAppsResult> {
    const request = JSON.stringify(action);
    switch (action.kind) {
      case 'notes_search': {
        const { notes, total } = parseJson<{ notes: NoteSummary[]; total: number }>(await this.#run(NOTES_SEARCH, [request], signal), 'Notes');
        return { detail: notes.length === 0 ? (action.query ? 'No notes match.' : 'There are no notes.') : `${plural(notes.length, 'note')} shown of ${total}.`, notes, total };
      }
      case 'notes_read': {
        const note = parseJson<Note | null>(await this.#run(NOTES_READ, [request], signal), 'Notes');
        if (!note) return { detail: 'No note with that id. Search the notes again for current ids.' };
        return { detail: `Note “${note.title}”.`, note };
      }
      case 'notes_create': {
        const { folder } = parseJson<{ folder: string }>(await this.#run(NOTES_CREATE, [request], signal), 'Notes');
        return { detail: `Added the note “${action.title}” to ${folder || 'Notes'}.` };
      }
      case 'contacts_search': {
        const { contacts, total } = parseJson<{ contacts: ContactCard[]; total: number }>(await this.#run(CONTACTS_SEARCH, [request], signal), 'Contacts');
        return { detail: contacts.length === 0 ? 'No contact matches that name.' : `${plural(contacts.length, 'contact')} shown of ${total}.`, contacts, total };
      }
      case 'music_now_playing': {
        const track = parseJson<NowPlaying>(await this.#run(MUSIC_NOW, [], signal), 'Music');
        return { detail: playingLine(track), track };
      }
      case 'music_play':
        if (action.query) {
          const found = parseJson<{ track: NowPlaying; total: number } | null>(await this.#run(MUSIC_PLAY_SEARCH, [request], signal), 'Music');
          if (!found) return { detail: `Nothing in the Music library matches that ${action.match}.` };
          return { detail: playingLine(found.track), track: found.track, total: found.total };
        }
        return this.#control(request, signal);
      case 'music_pause':
      case 'music_next':
      case 'music_previous':
        return this.#control(request, signal);
      case 'photos_albums': {
        const { albums, total } = parseJson<{ albums: PhotoAlbum[]; total: number }>(await this.#run(PHOTOS_ALBUMS, [request], signal), 'Photos');
        return { detail: albums.length === 0 ? 'No albums match.' : `${plural(albums.length, 'album')} shown of ${total}.`, albums, total };
      }
      case 'photos_recent': {
        const found = parseJson<{ photos: PhotoItem[]; total: number } | null>(await this.#run(PHOTOS_RECENT, [request], signal), 'Photos');
        if (!found) return { detail: 'No album with that name. List the albums for their exact names.' };
        return { detail: `${plural(found.photos.length, 'item')} shown of ${found.total}.`, photos: found.photos, total: found.total };
      }
    }
  }

  async #control(request: string, signal: AbortSignal): Promise<MacAppsResult> {
    const track = parseJson<NowPlaying>(await this.#run(MUSIC_CONTROL, [request], signal), 'Music');
    return { detail: playingLine(track), track };
  }
}
