/** The trace viewer's pure helpers (renderer `features/trace/trace-view.ts`). */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { DesktopTraceSpan } from '../src/desktop/contracts.ts';
import { outcomeLabel, spanDetail, spanTooltip, statusIcon, traceHeadline } from '../src/renderer/src/features/trace/trace-view.ts';

const span = (extra: Partial<DesktopTraceSpan>): DesktopTraceSpan => ({
  id: 's1', kind: 'model', name: 'worker · qwen3:14b', startMs: 0, durationMs: 1_200, status: 'ok', attrs: {}, ...extra,
});

test('the headline names the time, the twin, the route and the total time', () => {
  const started = new Date(2026, 11, 6, 9, 5).toISOString();
  assert.equal(
    traceHeadline({ id: 't', twin: 'vyomara', startedAt: started, durationMs: 3_240, outcome: 'completed', route: 'talker', preview: 'hi', spanCount: 3 }),
    '09:05 · Vyomara · talker · 3.2 s',
  );
});

test('outcomes read plainly', () => {
  assert.equal(outcomeLabel('completed'), 'ok');
  assert.equal(outcomeLabel('canceled'), 'stopped');
  assert.equal(outcomeLabel('failed:unavailable'), 'failed (unavailable)');
  assert.equal(statusIcon('error'), '!');
});

test('a span detail shows the useful attributes in a fixed order', () => {
  assert.equal(spanDetail(span({ attrs: { model: 'qwen3:14b', firstTokenMs: 840, prefix: 'abc' } })), 'qwen3:14b · first token 840 ms');
  assert.equal(spanDetail(span({ kind: 'route', attrs: { path: 'worker', talkerTried: false } })), '→ worker');
  assert.equal(spanDetail(span({ kind: 'privacy', attrs: { forbidden: 2 } })), '2 kept back');
  assert.equal(spanDetail(span({ kind: 'tool', name: 'Reading src/a.ts', attrs: { tool: 'read_file' } })), 'read_file');
  assert.match(spanTooltip(span({ attrs: { prefix: 'abc', messages: 4 } })), /prefix: abc\nmessages: 4/u);
});
