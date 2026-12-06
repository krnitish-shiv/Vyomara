/**
 * Wellbeing for one request (spec §11): today's screen time from the desktop's
 * local usage sampler and the hour, turned into at most one hint a day by
 * `empire/governance/wellbeing.ts`. The "hinted today" mark lives in memory.db
 * meta; incognito reads it but never writes it.
 */
import { wellbeingHint } from '../empire/governance/wellbeing.ts';
import type { MemoryItemStore } from '../storage/memory-items.ts';
import type { UsagePort } from '../tools/actions/index.ts';

const HINTED = 'wellbeing-hinted-day';

function localDay(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function wellbeingFor(
  store: Pick<MemoryItemStore, 'getMeta' | 'setMeta'>,
  usage: UsagePort | undefined,
  options: { readonly incognito?: boolean; readonly now?: Date } = {},
): string | undefined {
  const now = options.now ?? new Date();
  const today = localDay(now);
  let screenSeconds = 0;
  try {
    screenSeconds = (usage?.usageSince(today) ?? []).filter(row => row.day === today).reduce((sum, row) => sum + row.seconds, 0);
  } catch {
    // No usage data: only the late-night signal remains.
  }
  const hint = wellbeingHint({ screenSeconds, hour: now.getHours(), hintedToday: store.getMeta(HINTED) === today });
  if (hint && !options.incognito) {
    try { store.setMeta(HINTED, today); } catch { /* a hint twice is better than a failed request */ }
  }
  return hint;
}
