/**
 * The owner's Notes, Contacts, Music and Photos as plain data (spec §6.2:
 * desk 3 Sandesh "Contacts", desk 9 Kala "Music, Photos", desk 6 notes): the
 * port the mac_apps tool uses and the Mac connector implements. Layer 0, so
 * both sides can import it. Deliberately missing: editing or deleting a note,
 * changing a contact, exporting or deleting a photo.
 */
export interface NoteSummary {
  /** Notes' own id ("x-coredata://…"), used by `notes_read`. */
  readonly id: string;
  readonly title: string;
  readonly folder: string;
  /** Local time last changed, "2026-12-07T15:00". */
  readonly modified: string;
  /** A short piece of the text (around the match when searching). */
  readonly snippet: string;
}

export interface Note extends Omit<NoteSummary, 'snippet'> {
  readonly body: string;
}

export interface ContactField {
  /** "mobile", "home", "work", … */
  readonly label: string;
  readonly value: string;
}

export interface ContactCard {
  readonly name: string;
  readonly organization: string;
  readonly phones: readonly ContactField[];
  readonly emails: readonly ContactField[];
  /** "1990-04-12", or "--04-12" when the year is not known; empty when none. */
  readonly birthday: string;
}

export interface NowPlaying {
  readonly state: string;
  readonly name?: string;
  readonly artist?: string;
  readonly album?: string;
  readonly playlist?: string;
  readonly durationSeconds?: number;
  readonly positionSeconds?: number;
}

export interface PhotoAlbum {
  readonly name: string;
  readonly count: number;
}

export interface PhotoItem {
  readonly name: string;
  readonly filename: string;
  /** Local time taken, "2026-12-07T15:00". */
  readonly date: string;
  readonly favorite: boolean;
  readonly width: number;
  readonly height: number;
}

/** What `music_play` with a query looks for in the owner's library. */
export type MusicMatch = 'song' | 'artist' | 'album' | 'playlist';

export type MacAppsAction =
  | { readonly kind: 'notes_search'; readonly query?: string; readonly limit: number }
  | { readonly kind: 'notes_read'; readonly id: string }
  | { readonly kind: 'notes_create'; readonly title: string; readonly body: string; readonly folder?: string }
  | { readonly kind: 'contacts_search'; readonly query: string; readonly limit: number }
  | { readonly kind: 'music_now_playing' }
  | { readonly kind: 'music_play'; readonly query?: string; readonly match: MusicMatch }
  | { readonly kind: 'music_pause' }
  | { readonly kind: 'music_next' }
  | { readonly kind: 'music_previous' }
  | { readonly kind: 'photos_albums'; readonly query?: string; readonly limit: number }
  | { readonly kind: 'photos_recent'; readonly album?: string; readonly limit: number };

export interface MacAppsResult {
  readonly detail: string;
  readonly notes?: readonly NoteSummary[];
  readonly note?: Note;
  readonly contacts?: readonly ContactCard[];
  readonly track?: NowPlaying;
  readonly albums?: readonly PhotoAlbum[];
  readonly photos?: readonly PhotoItem[];
  /** How many matched in all, when more may exist than were returned. */
  readonly total?: number;
}

export interface MacAppsPort {
  perform(action: MacAppsAction, signal: AbortSignal): Promise<MacAppsResult>;
}
