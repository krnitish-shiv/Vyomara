# ADR-0036: Check before speak (spec §4.2)

- **Status:** Accepted
- **Date:** 2026-12-06

## Context

The twins share one memory table. Each twin has a private vault, and the owner can keep a fact from one twin ("Vyom ko mat batana"). The access rule in SQL keeps those items out of the other twin's retrieval, but a reply can still reveal them: the model may infer, repeat something from the session, or a desk may bring a fact back. Spoken replies make a leak worse, because speech cannot be taken back.

## Decision

1. **Vet every clause before it is shown or spoken.** When anything is forbidden for the answering twin (`MemoryItemStore.forbiddenFor`: the other twin's vault and items kept from this twin), `app/request.ts` gives the agent `leakingItems` as `vetText`. `core/text/vetted-stream.ts` holds streamed text to clause boundaries; a clause goes to the screen and the voice only when the draft so far is clean. With nothing forbidden (the usual case) there is no buffering.
2. **Regenerate once, then deflect.** A refused draft is dropped (never stored), the model is asked once more with a one-time nudge (system prompt and tools unchanged), and a second refusal ends with `leakDeflection(twin)`. The ledger records `privacy.leak_regenerated` / `privacy.leak_blocked` with counts only.
3. **Backstop on the finished reply.** `checkReply` (string overlap) runs on the whole reply; with the knowledge index on, `semanticLeaks` adds embedding similarity (reply sentences against the vectors of forbidden items, cosine ≥ 0.86) for paraphrases. A hit replaces the reply and the history with the deflection.
4. **The vetted twin is the one answering** (after the door), and talker drafts are vetted too: a refused talker draft hands over to the worker.

## Consequences

- When the other twin has private memories, text and voice arrive clause by clause instead of word by word.
- String matching misses paraphrases unless the knowledge index is on; the threshold may need tuning after the privacy eval with embeddings.
- The strictest path costs three drafts (talker, worker, regeneration).
