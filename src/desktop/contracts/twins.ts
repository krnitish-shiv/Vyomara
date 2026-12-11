/** IPC contract: The twins: identity cards, mood, evolving self, memories, proactive messages and feedback. */
import type { PersonaId } from '../../core/persona.ts';

/** A twin's identity card (spec §3.1); mirrors `IdentityCard` in empire/twins. */
export interface DesktopIdentityCard {
  readonly id: PersonaId;
  readonly name: string;
  readonly gender: 'male' | 'female';
  readonly ageFeel: string;
  readonly voice: { readonly engine: string; readonly speaker: string };
  readonly backstoryAnchors: readonly string[];
  readonly coreValues: readonly string[];
  readonly tastes: Readonly<Record<string, readonly string[]>>;
  readonly strengths: readonly string[];
  readonly speechStyle: {
    readonly markers: readonly string[];
    readonly sentenceLength: string;
    readonly never: readonly string[];
  };
  readonly fewShot: readonly { readonly user: string; readonly twin: string }[];
}

export interface DesktopIdentityView {
  readonly card: DesktopIdentityCard;
  /** True when the owner's edited copy is in use. */
  readonly edited: boolean;
  /** The card as the twin reads it each turn. */
  readonly preview: string;
}

export interface DesktopIdentityPreview {
  readonly preview?: string;
  readonly problem?: string;
}

export interface DesktopProactive {
  readonly enabled: boolean;
  readonly cap: number;
  readonly calendar: boolean;
  readonly sentToday: number;
}

export interface DesktopProactiveMessage {
  readonly title: string;
  readonly text: string;
  readonly twin: PersonaId;
}

export interface DesktopFeedback {
  readonly rating: 'up' | 'down';
  readonly replyId: string;
  readonly sessionId?: string;
  readonly twin?: PersonaId;
  readonly note?: string;
  /** What the owner asked, and the reply rated. */
  readonly prompt?: string;
  readonly reply?: string;
}

/** A twin's mood for the owner (spec §5, §11 "see the mood and its cause"): words only. */
export interface DesktopMoodView {
  readonly twin: PersonaId;
  /** A few Roman-Hinglish words, e.g. "khush, par thoda thaka hua". */
  readonly label: string;
  /** Why, e.g. "abhi ek kaam theek se ho gaya"; absent when nothing recent moved it. */
  readonly cause?: string;
  readonly causeAt?: string;
  /** Recent events, newest first. */
  readonly recent: readonly { readonly label: string; readonly at: string }[];
}

/** One evolving-self changelog entry: who changed it, what, and when. */
export interface DesktopSelfChange {
  readonly id: string;
  readonly at: string;
  readonly by: 'owner' | 'reflection' | 'revert';
  readonly summary: string;
  readonly before: string;
  readonly after: string;
  readonly reverted: boolean;
}

export interface DesktopSelfView {
  readonly twin: PersonaId;
  readonly text: string;
  /** True while the shipped default is in use. */
  readonly isDefault: boolean;
  readonly maxChars: number;
  /** Newest first. */
  readonly changes: readonly DesktopSelfChange[];
}

export interface DesktopMemory {
  readonly id: string;
  readonly text: string;
  /** Project root, when the memory is about one project. */
  readonly project?: string;
  readonly createdAt: string;
  /** Set when the memory is in one twin's private vault (the other twin cannot read it). */
  readonly vault?: 'vyom' | 'vyomara';
  /** Twins this memory is kept from ("Vyom ko mat batana"). */
  readonly keptFrom?: readonly ('vyom' | 'vyomara')[];
  /** Who it is about: the owner, one twin, or the world. */
  readonly subject: 'user' | 'vyom' | 'vyomara' | 'world';
  /** Which twin(s) heard it (provenance). */
  readonly heardBy: readonly ('vyom' | 'vyomara')[];
  /** How it was learned: "user_said", "twin_observed", "inferred", "user_edited", … */
  readonly source: string;
  /** The owner pinned it: always kept, shown first. */
  readonly pinned: boolean;
  /** The twins who can read it (by the SQL access rule). */
  readonly visibleTo: readonly ('vyom' | 'vyomara')[];
  /** What kind of memory it is; absent means a plain fact. Diary entries are shown in the Diary view only. */
  readonly kind?: 'fact' | 'episode' | 'diary' | 'reflection' | 'feeling' | 'promise' | 'plan' | 'fiction';
  /** The owner hid it: no twin recalls it, and the viewer folds it away until shown again. */
  readonly hidden?: true;
}

/** A skill the owner taught (ADR-0040), as Yaad-khana lists it. */
export interface DesktopTaughtSkill {
  /** Desk id or twin id. */
  readonly owner: string;
  readonly ownerLabel: string;
  readonly name: string;
  readonly when: string;
  readonly steps: readonly string[];
}
