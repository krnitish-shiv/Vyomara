# ADR-0035: Opt-in cloud helper (Coarena)

- **Status:** Accepted; off by default. Amends the "Local-first" rule in CONTRIBUTING.md for this one, opt-in, disclosed network call.
- **Date:** 2026-12-05

## Context

Some tasks are too hard for the local 14B worker (tricky logic, math, code design, careful drafts) and contain nothing private. The Coarena Model API offers an OpenAI-compatible endpoint (`https://coarena.ai/api/v1`, `POST /chat/completions`, Bearer key) with a free tier: about $1 a day, 10 requests a minute, 2 at a time, models `ergo-1-0`, `deepseek-v4-1-flash-1017` and `gemini-3-8-flash`. Errors: 429 `insufficient_quota`, 5xx `upstream_capacity`.

**Coarena stores every prompt and reply indefinitely and sells datasets to AI labs.** Anything sent there is public, for privacy purposes. Spec §10.2 says cloud use is opt-in and clearly shown, and no owner data leaves except through tools the owner invoked.

## Decision

1. **Off by default.** The cloud helper is on only when `VYOM_CLOUD_HELPER=coarena` **and** `COARENA_API_KEY` are both set when the process starts. `VYOM_CLOUD_MODEL` picks the first model (default `ergo-1-0`); the others follow in the order ergo → deepseek → gemini. `VYOM_CLOUD_BASE_URL` overrides the URL (https only; http only on loopback, for tests). An owner-facing switch on the Saltanat page comes later.
2. **An engine-backed desk, Badal** (`data/desks/badal/desk.json`, `"engine": "cloud"`). It is not one of the spec's ten desks and has no number. It joins the delegate roster (`deskRoster(true)`) only when the cloud helper is on. The twin chooses it with `delegate` like any other desk; code never routes to it, and other desks cannot ask it for help (`resolveDeskHint` refuses engine desks).
   - *Why a desk, not an `engine` argument on every desk run:* a cloud run gets no tools, so "Khoj on the cloud" would really be "the cloud model without Khoj's tools". A separate desk says what it is. It also keeps the prompt cache rule: the roster is fixed for the life of the process (the setting is read once from the environment), so the delegate tool text and system prompt are byte-identical on every request. With the helper off, the roster is exactly `DESK_ROSTER` and nothing changes.
3. **The privacy wall** (`src/empire/governance/privacy.ts`, `prepareForCloud`), enforced in code before any call:
   - Only the task text the twin wrote travels, with Badal's static brief, the static report format and a fixed system prompt. No memory view, no session history, no identity card, no pictures, no file contents unless the twin pasted them into the task.
   - **Refused** (the model sees the tool error "This task contains private information; do it locally."; the ledger notes `cloud.refused { reason }`) when the task: looks like a secret (`looksSecret`: passwords, keys, OTPs, PINs, cards, Aadhaar, PAN); says who must not hear it (`secretFrom` for either twin); or reveals anything in either twin's private vault or kept secret from either twin (the leak matcher over `MemoryItemStore.forbiddenFor` for both twins); or is empty or longer than 3,000 characters.
   - **Redacted** when it passes: e-mail addresses, phone numbers (10+ digits) and the owner's names (read locally from memory items such as "my name is …", "my wife …") become `[email]`, `[phone]`, `[name]`.
   - **No tools** are ever sent: nothing the cloud model says can touch the Mac.
4. **Fallback and breakers.** Each model is an `OpenAICompatibleProvider` wrapped in `withBreaker` (`breakerFor('cloud:<url>:<model>')`). Offline, 5xx and `upstream_capacity` are `unavailable`: the breaker counts them and the next model is tried. 429 is `quota`: shared by every model, so the cloud is skipped. After the last model, or on quota or any other failure, the local worker runs Badal's task (no memory view, Badal's local tools only) and the report begins "(Done locally: …)". The ledger notes `cloud.fallback { reason }`.
5. **Disclosure.** The activity drawer shows "Badal (Ergo) se madad li" for every cloud call, "Badal ko nahi bheja: private baat" for a refusal, and a line when the work was done locally. Badal's roster line tells the twin that a cloud model sees and keeps the task text.
6. **The key** is read from the environment into a function on the config (`cloudHelper.apiKey()`), so it never appears when the config is printed or serialised. It goes only into the `Authorization` header. Errors carry fixed messages chosen by code, never the server's body. Ledger notes carry the model, sizes and codes only (`cloud.used { model, chars_sent, redactions }`), never content.

## Consequences

- With no environment variables set, Vyomara makes no cloud call and its prompts and tools are unchanged (tested).
- The privacy wall is a string matcher. It catches what the leak check catches (shared phrases and content words), not paraphrases; padaav 2's embedding matcher plugs into the same `LeakMatcher`. Household and twin-shared facts are not blocked, only redacted for names, e-mails and phones; the twin must still judge what to send. The roster line says so.
- Free-tier limits (10 a minute, 2 at a time) are not throttled locally; a 429 simply falls back to local.
- Tests use fake servers only (`test/cloud-helper.test.ts`, `test/request-cloud-helper.test.ts`). `scripts/try-cloud-helper.ts` is the manual live check.
