/**
 * Each twin's identity card (spec §3.1): who they are, their values, tastes,
 * strengths and speech style, with a few Hinglish exchanges for style only.
 * Defaults ship in data/twins/<id>.json; the owner's edited copy lives in the
 * app data folder (twins/<id>.json) and wins. The model can never change it.
 *
 * The rendered text goes in the per-turn context, not the system prompt, and
 * is byte-stable per twin, so each twin keeps its own warm prompt prefix.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vyomDefault from '../../../data/twins/vyom.json' with { type: 'json' };
import vyomaraDefault from '../../../data/twins/vyomara.json' with { type: 'json' };
import type { TwinId } from '../../storage/memory-items.ts';

export interface IdentityCard {
  readonly id: TwinId;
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

const DEFAULTS: Readonly<Record<TwinId, IdentityCard>> = {
  vyom: vyomDefault as IdentityCard,
  vyomara: vyomaraDefault as IdentityCard,
};

const MAX_LIST = 10;
const MAX_TEXT = 200;

const isText = (value: unknown, max = MAX_TEXT): value is string => typeof value === 'string' && value.trim() !== '' && value.length <= max;
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= MAX_LIST && value.every(item => isText(item));

/** A card from disk is used only if it is complete and within bounds; otherwise the default stays. */
export function isIdentityCard(value: unknown, id: TwinId): value is IdentityCard {
  if (typeof value !== 'object' || value === null) return false;
  const card = value as Record<string, unknown>;
  const style = card.speechStyle as Record<string, unknown> | undefined;
  const voice = card.voice as Record<string, unknown> | undefined;
  return card.id === id && isText(card.name, 40) && (card.gender === 'male' || card.gender === 'female') && isText(card.ageFeel, 40)
    && typeof voice === 'object' && voice !== null && isText(voice.engine, 40) && isText(voice.speaker, 40)
    && isTextList(card.backstoryAnchors) && isTextList(card.coreValues) && isTextList(card.strengths)
    && typeof card.tastes === 'object' && card.tastes !== null && Object.values(card.tastes).every(isTextList)
    && typeof style === 'object' && style !== null && isTextList(style.markers) && isText(style.sentenceLength, 40) && isTextList(style.never)
    && Array.isArray(card.fewShot) && card.fewShot.length <= MAX_LIST
    && card.fewShot.every(item => typeof item === 'object' && item !== null && isText((item as { user?: unknown }).user) && isText((item as { twin?: unknown }).twin));
}

export function defaultIdentity(id: TwinId): IdentityCard {
  return DEFAULTS[id];
}

/** The owner's edited card from `dataFolder/twins/<id>.json`, else the default. */
export function loadIdentity(id: TwinId, dataFolder?: string): IdentityCard {
  if (dataFolder) {
    try {
      const value: unknown = JSON.parse(readFileSync(join(dataFolder, 'twins', `${id}.json`), 'utf8'));
      if (isIdentityCard(value, id)) return value;
    } catch {
      // No edited card: the default.
    }
  }
  return DEFAULTS[id];
}

/** The card as context text: the same bytes every turn for the same card. */
export function renderIdentity(card: IdentityCard): string {
  const tastes = Object.entries(card.tastes).map(([kind, items]) => `${kind}: ${items.join(', ')}`).join('; ');
  return [
    `Who you are (${card.name}, ${card.gender}, feels ${card.ageFeel}). These never change; never contradict them:`,
    ...card.backstoryAnchors.map(line => `  - ${line}`),
    `Values: ${card.coreValues.join(', ')}. Strengths: ${card.strengths.join(', ')}. Tastes: ${tastes}.`,
    `How you talk: ${card.speechStyle.markers.join(', ')}; ${card.speechStyle.sentenceLength} sentences. Never: ${card.speechStyle.never.join('; ')}.`,
    'Examples of your style (tone only, not actions):',
    ...card.fewShot.map(shot => `  Owner: ${shot.user} → You: ${shot.twin}`),
  ].join('\n');
}
