/**
 * The owner's Shortcuts (spec §6, Doot layer, desk 10 Kavach "smart
 * devices"): listing them and running one by its exact name. This is how
 * HomeKit lights, plugs, and scenes are reached, through shortcuts the owner
 * made. Layer 0. See ADR-0039.
 */

/** Most shortcut names returned by one list. */
export const MAX_SHORTCUTS = 200;
/** Characters of a shortcut's output kept. */
export const MAX_SHORTCUT_OUTPUT = 2_000;

export interface ShortcutList {
  readonly names: readonly string[];
  /** More shortcuts exist than were returned. */
  readonly truncated: boolean;
}

export interface ShortcutRun {
  /** What the shortcut printed (its output, if any), bounded. */
  readonly output: string;
  readonly truncated: boolean;
}

export interface ShortcutsPort {
  list(signal: AbortSignal): Promise<ShortcutList>;
  /** Runs the shortcut with exactly this name; never through a shell. */
  run(name: string, signal: AbortSignal): Promise<ShortcutRun>;
}

/** A name that can be passed as one argument: one line, no control characters, not an option. */
export function isShortcutName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= 120
    && value.trim() === value && !value.startsWith('-') && !/\p{Cc}/u.test(value);
}
