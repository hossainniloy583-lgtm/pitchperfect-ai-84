# Phase 2 — Entitlements and usage accounting

## Reconciliation (database, 2026-10-13)
- Every account's plan on file is **Free**; no billing provider, no paid subscription IDs, no webhook code exists.
- Admin accounts were given **Agency features** (entitlements.server: admin → Agency) but **Free quotas** (usage.server read only the subscription). That is the "Agency / 10 of 10" mismatch. Agency = 2,000 is a configured catalog value, not a purchased plan for anyone.
- Quotas were duplicated in usage.server, leads.server and prospectiq (pricing copy); counters were read-then-write (lost updates under concurrency), and charges had no idempotency.

## Model
- Catalog: `PLAN_QUOTAS` in plans.ts (one source; pricing copy is tested against it).
- Effective tier = highest of subscription, an unexpired `entitlement_overrides` row (reason + expiry required), admin test access. Source is returned and shown in the UI.
- Ledger: `usage_ledger` pending → succeeded | failed, succeeded → refunded. No deletes, no edits to amounts (trigger). `reserve_usage` locks the month's usage row, is idempotent per key, and counts settled usage + live pending reservations against the limit. `settle_usage` moves counters only on success/refund.
- Keys: analysis/outreach `…:<request_id or new uuid>`; reveal `reveal:<lead id>`; Rover Team `agent_reveal:<output id>`. A failed key moves to `key#2…` so a real retry can run; duplicates of a live attempt get "in progress"; a succeeded key is never charged twice.

## Test matrix
| Case | Method | Result |
|---|---|---|
| Same key twice | SQL (rolled back) | PASS — same row returned, no second charge |
| Limit reached with pending holds | SQL | PASS — over_limit |
| Failed releases quota | SQL | PASS |
| Double settle | SQL | PASS — counted once |
| Refund | SQL | PASS — counter back to 0, history kept |
| Illegal transition / delete / edit | SQL | PASS — blocked |
| Browser/other roles calling charge functions | psql as non-service role | PASS — permission denied |
| Upgrade/downgrade, override expiry, admin | vitest | PASS |
| Pricing copy matches quotas | vitest | PASS |
| Usage page / sidebar one truth | Playwright | PASS |
| Two parallel successes at last credit | — | NOT RUN (row lock FOR UPDATE serialises; not exercised live) |
| Webhook delay | — | NOT APPLICABLE (no billing provider) |
| Stale UI across tabs | react-query refetch on focus | NOT RUN live |
| Two tenants | RLS owner-only SELECT | PASS by inspection |
