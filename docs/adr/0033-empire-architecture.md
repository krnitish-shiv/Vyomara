# ADR-0033: Empire architecture

- **Status:** Accepted
- **Date:** 2026-11-29
- **Spec:** [empire-spec.md](../empire-spec.md), layout in [code-organisation.md](../code-organisation.md)

## Context

The owner approved the empire design: two twins (Vyom, Vyomara) as the only faces, ten teams behind them, shared memory, a ledger of work, and local models on one 24 GB Mac. Outside research showed that role-split agents waste tokens and the Ollama prefix cache on one GPU, and that privacy enforced only by prompts leaks.

## Decision

1. **Desks, not member agents.** Each team is a desk: one static brief plus about six skills loaded on demand (`data/desks/<id>/`). Subagents only for sweeps, big reads and verification.
2. **Agent as a tool, one hop.** A twin calls a desk; the desk returns a structured report; the twin always speaks. Help requests are a report field that code schedules, depth 1.
3. **Task ledger in SQLite** (`task`, `step_event`): state, plan, budgets, spent, and an event log that doubles as the trace. Completed steps are never redone on resume; side-effecting steps record an idempotency key first.
4. **Budgets are code**: tool calls per run, replans, wall clock, and duplicate-call detection stop loops.
5. **Memory access rules are SQL**, checked before any search (padaav 1).
6. **Mood numbers are owned by code**, never by the model (padaav 2).
7. **Escalation and modes are rule-based**: Voice + work (worker + talker) is the default; Deep work is an explicit, visible switch. A model never decides to escalate itself.
8. **Fallback tiers and circuit breakers** per engine: a failed engine gives an honest message and a resume option, never a silent hang.

## Consequences

- New tables and modules under `src/empire/` and `src/storage/`, built padaav by padaav with the acceptance criteria in spec §14.
- `src/tasks/task-run.ts` is absorbed by the ledger.
