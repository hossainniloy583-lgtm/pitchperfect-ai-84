# Phase 3 — Lead quality, contact verification and deduplication

## A. Current behaviour (read from code)
- One flat `leads` table mixes company and person. Dedup key is `apollo_person_id`; web leads use `web:<domain or slugified name>`, so the same company without a domain ("Smile Dental Ltd" vs "Smile Dental") becomes two rows, and two franchise branches sharing a name could collapse into one.
- Web search returns emails inline and the row is saved with `revealed = true` for free; it is shown like a revealed contact with no source URL or verification state.
- `webRevealLead` asks the AI for "found" details but stores no source URL, so a claimed email cannot be checked. `email_status` is either an Apollo value or `public_web`.
- Reveal is charged once via `chargeOnce` (Phase 2), but a reveal that returns only a generic inbox or a name still charges.
- No contact readiness filter, no "last checked", no "enrich later" queue.

## B. Root causes / unknowns
- Duplicates: weak identity key (name slug fallback) — proven by `webId()`.
- Possible invented contacts: emails accepted without a source page or a domain match — proven by code path; actual hallucination rate NOT measured.
- Unknown: Apollo still not connected (only web provider testable); AI credits needed for live runs.

## C. Changes (additive only)
Migration `0014_lead_quality`:
- `leads` new nullable columns: `company_key` (normalized domain, else name+city), `candidate_status` (company_found / decision_maker_found / contact_public_unverified / contact_verified / contact_unavailable / stale, default company_found), `contact_source_url`, `contact_confidence` (low/medium/high), `match_reason`, `last_checked_at`, `enrich_later` (bool, default false), `provenance` jsonb (provider, fetched at, cost). Backfill status + key for existing rows. Index on (user_id, company_key).
- No new tables, no drops; `revealed` and `email_status` kept for compatibility.

Code:
- `src/lib/lead-quality.ts` (new, pure): normalize domain/name/person/role, company key, franchise rule (merge only on same domain), phone/URL/email validation, status derivation, staleness (90 days), contact-chance preview. Unit tests.
- `src/lib/enrichment.server.ts` (new): provider interface `{ id, search, enrich, costCeiling, timeoutMs }` with Apollo and Public-web adapters, per-reveal budget, fallback without double charge, provenance record.
- `lead-search.server.ts`: save via company key (merge duplicates within a batch and against existing rows), never mark search results as revealed, store emails found during search as `contact_public_unverified` hidden until reveal (consistent with "never expose unrevealed email" rule).
- Reveal (`leads.functions.ts`): email kept only if its domain matches the company domain or a source URL is returned and is on a public page; otherwise discarded. Charge only when a usable contact (email or phone with source) is stored; generic inbox labelled "general inbox", never "verified". `contact_verified` only for Apollo `verified` status.
- `leads.tsx`: per-row status badge, source, confidence, match reason, last checked; contact readiness filter; "Enrich later" toggle + filter; pre-reveal chance indicator. Existing layout and styling kept.

## D. Rollback
Revert code; new columns stay unused and are commented DEPRECATED. No data deleted.

## E. Risks and acceptance checks
- Risk: stricter rules may reveal fewer contacts (intended). Generic inboxes still allowed but labelled.
- Checks: vitest for conflicting data, staleness, null contact, phone/URL, franchise identity, batch dedup; typecheck; DB check that a no-contact reveal leaves usage unchanged; live browser search + reveal if AI credits allow (else NOT RUN).
- No secret or permission needed. No money spent beyond normal AI usage on a test search.
