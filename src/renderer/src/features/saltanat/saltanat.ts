/** Pure helpers for the Saltanat page: health line, memory bar, breaker words. */
import type { DesktopEngineStatus } from '../../../../desktop/contracts.ts';

export type Tone = 'good' | 'warn' | 'bad';

/** Ollama's state in one line, with a colour. */
export function ollamaHealth(status: DesktopEngineStatus): { readonly tone: Tone; readonly text: string } {
  if (status.ollama === 'down') return { tone: 'bad', text: 'Ollama is not answering. Start Ollama; tasks pause and can continue.' };
  if (status.breakers.some(breaker => breaker.state === 'open')) return { tone: 'warn', text: 'Ollama is up, but an engine failed recently and is resting.' };
  if (status.loaded.length === 0) return { tone: 'warn', text: 'Ollama is up; no model is loaded yet (the first reply loads one).' };
  return { tone: 'good', text: `Ollama is up · ${status.loaded.length} model${status.loaded.length === 1 ? '' : 's'} loaded.` };
}

/**
 * Models' share of this Mac's memory. Above 70% is amber (macOS and the voice
 * need room too, spec §9), above 85% red.
 */
export function memoryBar(status: DesktopEngineStatus): { readonly percent: number; readonly tone: Tone; readonly text: string } {
  const percent = status.totalGb > 0 ? Math.min(100, Math.round((status.usedGb / status.totalGb) * 100)) : 0;
  const tone: Tone = percent > 85 ? 'bad' : percent > 70 ? 'warn' : 'good';
  return { percent, tone, text: `${status.usedGb} GB of ${status.totalGb} GB held by models (${percent}%)` };
}

export function breakerText(state: 'closed' | 'open' | 'half-open'): string {
  return state === 'closed' ? 'working' : state === 'open' ? 'resting after failures' : 'trying again';
}
