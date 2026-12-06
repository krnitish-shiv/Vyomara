# visual

Visual hub (code-organisation §5.3, padaav 3): structured results drawn instead of long text.

- `tables.ts`: pure helpers. `isTableStart` / `readTable` find GitHub-style Markdown tables in a reply; `numberIn` reads Indian formats (₹20,000, 12.5k, 1.2 L, 40%); `barColumn` picks the numeric column worth drawing (2–12 rows, all non-negative).
- `TableCard.tsx` + `visual.css`: the table, with inline bars under the numeric column (a budget, expenses, a price comparison).

`ui/markdown.tsx` turns table lines into a `table` block rendered by `TableCard`. No prompt change: any reply with a table gets it. Later: trip-plan and comparison cards.
