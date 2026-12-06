/**
 * Pure helpers for showing a request trace (spec §13) as a tree: shared by the
 * CLI (`--trace`) and the renderer's trace viewer, so both nest spans the same
 * way. No Node APIs (renderer-safe).
 */

export interface TreeSpan {
  readonly id: string;
  readonly parentId?: string;
  readonly startMs: number;
}

export interface SpanNode<T extends TreeSpan> {
  readonly span: T;
  readonly depth: number;
  readonly children: readonly SpanNode<T>[];
}

/** Maximum nesting shown; deeper spans attach at this depth (a cycle can never loop). */
const MAX_DEPTH = 12;

/** Nests spans by `parentId` (unknown parents become roots), children in start order. */
export function buildSpanTree<T extends TreeSpan>(spans: readonly T[]): readonly SpanNode<T>[] {
  const ids = new Set(spans.map(span => span.id));
  const byParent = new Map<string | undefined, T[]>();
  for (const span of spans) {
    const parent = span.parentId !== undefined && ids.has(span.parentId) && span.parentId !== span.id ? span.parentId : undefined;
    const list = byParent.get(parent) ?? [];
    list.push(span);
    byParent.set(parent, list);
  }
  const seen = new Set<string>();
  const build = (parent: string | undefined, depth: number): SpanNode<T>[] =>
    [...(byParent.get(parent) ?? [])]
      .sort((a, b) => a.startMs - b.startMs)
      .filter(span => !seen.has(span.id) && (seen.add(span.id), true))
      .map(span => ({ span, depth, children: depth >= MAX_DEPTH ? [] : build(span.id, depth + 1) }));
  return build(undefined, 0);
}

/** Depth-first order, for flat lists with indentation. */
export function flattenSpanTree<T extends TreeSpan>(nodes: readonly SpanNode<T>[]): readonly SpanNode<T>[] {
  return nodes.flatMap(node => [node, ...flattenSpanTree(node.children)]);
}

/** "840 ms", "3.2 s", "2 m 05 s". */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '–';
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1_000);
  return `${Math.floor(seconds / 60)} m ${String(seconds % 60).padStart(2, '0')} s`;
}
