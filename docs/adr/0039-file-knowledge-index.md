# ADR-0039: File knowledge index (spec §4.3 "aapki files, PDFs, notes ka index")

- **Status:** Accepted; off by default
- **Date:** 2026-12-11

## Context

ADR-0038 built the knowledge index for memory items only. The design also
promises an index of the owner's own files, PDFs and notes. Reading files in
the background is a new kind of standing access: it happens without a request,
so it needs its own explicit scope, strict bounds and no network.

## Decision

1. **Explicit folders only.** `VYOM_KNOWLEDGE_FOLDERS` (JSON array, up to 8
   absolute folders, `~/` allowed) turns it on. Unset means no job work and no
   tool. The allowed filesystem roots (which default to the whole Mac) are not
   enough on their own: each chosen folder must also resolve inside them, not
   be protected or reached through a symlink, and not be `/`, `/Users`,
   `/Volumes`, `/private` or the home folder itself.
2. **Bounded, idle, local.** Job `file-index` (every 20 min, 120 s idle, the
   scheduler's busy rule keeps it off during requests and speech) walks the
   folders without following symlinks, skips hidden, dependency and build
   folders and Mac packages, and reads at most 60 changed files per run
   (text ≤ 1 MiB, documents ≤ 32 MiB, 60,000 characters and 60 chunks per
   file, 2,000 files and 20,000 chunks in all). PDFs go through Apple PDFKit in
   a JXA script and Word/RTF/ODT through `textutil`; the path is an argument,
   never script text. No new dependency.
3. **Incremental.** A file is read again only when its size or modified time
   changes; deleted files and folders taken off the list are dropped.
4. **Storage.** `<data>/knowledge.db` (owner-only): chunks (~1,000 characters,
   150 overlap) with FTS5, plus vectors under ADR-0038's embedder and breaker
   when `VYOM_EMBEDDINGS=on`; an embedder failure leaves word search working.
   Lines that look like a password, key, OTP or card number are dropped first.
5. **Tool.** `search_my_files` (read-only) returns at most 8 passages of at
   most 1,200 characters with their file path, marked `untrusted: true`.
   Desks share the twin's tool list (cached prefix), so the tool is in the
   shared list when the index is on (one slot) and absent when off; Khoj and
   Guru list it in their `desk.json` and their skills say when to use it.

## Consequences

- Turning the index on or off changes the tool list, so it is a restart-time
  setting (like the image engine), not a per-request switch. A Saltanat toggle
  and a folder picker are not built yet.
- Text from files reaches the local model only through the tool result; it is
  marked as data, but a hostile file can still try prompt injection, as with
  `read_file`.
- Brute-force cosine over at most 20,000 chunks stays fast; sqlite-vec can
  replace it later, as for memory.
