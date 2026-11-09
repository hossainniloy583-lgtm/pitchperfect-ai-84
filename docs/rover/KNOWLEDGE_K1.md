# Knowledge K1 — foundation

## What changed
- `/knowledge` has Overview (readiness 0–100 over 8 essentials), Facts, Library, Suggestions and Ask. Existing `business_facts`, `retrieveBrain`, offers, proof library and profile fields are unchanged; sections `faq`, `objections`, `voice` were added.
- Migration `0058_knowledge_library_k1`: `knowledge_sources`, `knowledge_chunks` (generated English tsvector GIN + trigram GIN), `business_facts.quote` / `source_id`, `knowledge_reserve_source` (service-only, advisory-locked quota), `knowledge_search` (SECURITY INVOKER, `auth.uid()` + company/selected-client scope), owner-folder SELECT policy on private `knowledge-files`.

## Rules
- Limits: 10 MB/file, 100 sources and 50 MB per user, 20 new sources/hour, 50,000 pasted characters, 10 same-site pages, 25 suggestions/source, Ask 30/hour, stale after 120 days, chunks ~1500 chars (max 2000) with 200 overlap.
- Uploads: extension + magic bytes must agree; text must be UTF-8 with no binary; the real stored size is re-checked against the 50 MB total; failed files are removed.
- Websites: `safeFetchHtml` (public IPs, DNS-checked, redirects re-checked, timeouts, byte cap, HTML only) plus `sameSite` (registrable domain via tldts) on every hop. Residual DNS-rebinding risk is the same as link previews.
- Workspace docs: read through the caller's RLS client (doc_access); stored as a snapshot with a link back.
- Suggestions: model output passes `verifyFacts` — verbatim quote, no number absent from the quote, no capitalised name absent from the source; stored as `proposed`. Agents still only see `confirmed` facts.
- Delete: removes file, chunks and proposed/dismissed facts; confirmed facts stay and show "Source removed".
- Ask: confirmed facts (company + selected client) + top 8 chunks; fenced as untrusted; answers without valid citations become "That's not in your knowledge yet."; nothing is stored.

## Verification
- `knowledge.test.ts` (rules, parsing, Ask grounding) and `knowledge-live.test.ts` (owner-only reads, refused client writes and quota RPC, client-scope isolation in search/retrieval, quota, delete semantics).
- Browser 1280/390: paste → 5 verified suggestions → confirm → cited answer and a "not in your knowledge" answer; real PDF read, fake PDF refused; no overflow on mobile.

## Not yet
- Library chunks and citations are not yet used by agents/drafts (facts still flow via retrieveBrain).
- Real third-party websites and large/scanned PDFs (no OCR) not tested; published runtime not tested.
