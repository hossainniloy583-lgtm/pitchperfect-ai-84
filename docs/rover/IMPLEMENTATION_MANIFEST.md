# Rover Implementation Manifest

Source of truth for phase work. Verify against real files; do not trust chat history.

## Phase 0 — Baseline inventory (2026-10-13) — docs only

- Changed files: `docs/rover/IMPLEMENTATION_MANIFEST.md`, `docs/rover/PHASE_0_BASELINE.md` (new). No code, schema, config or dependency change.
- Migrations: none added. Current head: `drizzle/migrations/0010_business_brain_agent_identity.sql` (plus two legacy `supabase/migrations/2026082612*` files).
- Verified: typecheck PASS, unit tests PASS (2 files / 6 tests), lint FAIL (pre-existing, 2,339 of 2,347 errors are prettier formatting).
- NOT RUN: end-to-end browser journeys, security scanner, RLS cross-account test, production header check, background runner on published site.
- Feature flags deployed: none.
- Unresolved risks: see risk register in `PHASE_0_BASELINE.md`.
- Next-phase prerequisites: user approval of the Phase 1 scope; AI Gateway credits (earlier HTTP 402); the reference video/screenshots for the recorded anomalies; decision on Apollo connection.

## Phase 1 — Discovery performance and reliable jobs (2026-10-13)

- Changed files: `src/lib/lead-jobs.ts` (new, pure job rules), `src/lib/lead-search.server.ts` (new, job runner), `src/lib/leads.server.ts` (deadlines, streaming partial parse, Apollo timeout, low reasoning on web search), `src/lib/leads.functions.ts` (`sendLeadMessage` replaced by `startLeadSearch` / `runLeadSearch` / `getLeadSearchJob` / `getActiveLeadSearch` / `cancelLeadSearch`), `src/lib/rate-limit.server.ts` (`lead_search_run`), `src/routes/_authenticated/leads.tsx` (progress panel, Stop, polling, resume/auto-retry), `src/lib/__tests__/lead-jobs.test.ts` (new).
- Migration: `drizzle/migrations/0011_lead_search_jobs.sql` — additive table `lead_search_jobs` (owner SELECT policy only; writes via service role). Rollback: point the page back at the previous single-request flow; leave the table unused (mark deprecated). No existing data touched.
- Verified: typecheck PASS; unit tests PASS (15/15); live browser search PASS (feedback 1.6 s, partial results saved, single job/single user message on double submit, no duplicate leads); Stop PASS (job stays cancelled, no leads saved after stop); owner-only SELECT policy present.
- NOT RUN: second real tenant in a browser (checked by policy only), expired-session browser run, 50-result intent end-to-end, published-site behaviour.
- Flags: none (search is not a sensitive/outbound feature; no credits are charged by search).
- Risks: web-search provider latency is 36–52 s for 12 results, so the 15 s first-results target is NOT met for web search; if the tab closes, the worker may stop and the job resumes after 90 s when the user returns (no background runner yet); the "Search stopped" note is skipped when the worker is gone.
- Next-phase prerequisites: decide whether discovery should use the existing background runner (`agents-runner`) so searches finish with the tab closed; Apollo connection for faster first results.

## Phase 2 — Plan entitlements and usage accounting (2026-10-13)

- Changed files: `src/lib/plans.ts` (PLAN_QUOTAS, resolveTier, quotaFor), `src/lib/entitlements.server.ts` (overrides + source), `src/lib/usage.server.ts` (effective-tier limits, chargeOnce, refundCharge; removed consumeCredit/consumeOutreach), `src/lib/usage.functions.ts` (new, getUsageReport), `src/lib/analysis.functions.ts` (analysis + outreach via chargeOnce, optional request_id), `src/lib/leads.functions.ts` (reveal via chargeOnce), `src/lib/agents.functions.ts` (agent contact reveal via chargeOnce), `src/lib/leads.server.ts` (removed duplicate LEAD_LIMITS), `src/lib/profile.functions.ts` (planSource, billedPlan), `src/components/app-shell.tsx` (plan note), `src/routes/_authenticated/usage.tsx` (override notice, ledger table, outreach balance), `src/lib/__tests__/plans.test.ts` (new).
- Migrations: `0012_usage_ledger_entitlement_overrides` (tables entitlement_overrides, usage_ledger; guard trigger; reserve_usage / settle_usage, service-role only), `0013_reserve_usage_counts_existing_usage`. Additive; existing counters kept. Rollback: restore previous code; tables stay as unused history (never deleted).
- Verified: typecheck PASS; vitest 22/22 PASS; ledger SQL suite PASS in a rolled-back transaction; usage page in browser shows "Agency limits, plan on file Free, reason Admin test access", 1999/2000 analyses, 4998/5000 reveals, sidebar "admin test access".
- NOT RUN: true parallel last-credit race (two connections; needs committed test rows that the immutable ledger would keep forever), database clone, webhook delay (no billing provider exists), live analysis/reveal charge in browser (spends AI credits), second tenant browser run.
- Risks: admin test access gives Agency quotas (2,000) by the existing rule — needs owner confirmation; no billing provider, so plan changes are manual DB edits; pending reservations hold quota for up to 15 minutes if a worker dies.
- Next-phase prerequisites: owner decision on admin quotas; billing provider choice before any webhook work.

## Phase 3 — Lead quality, contact verification and deduplication (2026-10-13)

- Changed files: `src/lib/lead-quality.ts` (new, pure identity/validation/status rules), `src/lib/enrichment.server.ts` (new, provider interface: Apollo + public web, call budget, timeouts, provenance), `src/lib/lead-search.server.ts` (company-key dedup in batch and against saved rows; search no longer stores emails or marks rows revealed; match reason, provenance, last checked), `src/lib/leads.server.ts` (reveal prompt requires source URL, phone field, forbids email patterns), `src/lib/leads.functions.ts` (reveal via enrichContact, charge only when an email/phone is stored; `setEnrichLater`; getLeadChat masks contacts on unrevealed rows), `src/routes/_authenticated/leads.tsx` (status badge, chance preview, source/confidence/last checked, readiness filter, Enrich later), `src/lib/__tests__/lead-quality.test.ts` (new).
- Migration: `drizzle/migrations/0014_lead_quality.sql` — additive columns on `leads` (company_key, candidate_status, contact_source_url, contact_confidence, match_reason, last_checked_at, enrich_later, provenance) + backfill + index. Rollback: revert code; columns stay unused (comment DEPRECATED).
- Verified: vitest 36/36 PASS (14 new); typecheck PASS; build OK. Existing data: 62 web leads, 62 distinct company keys (no duplicates in current data, so a before/after duplicate rate could not be measured on real data — reduction shown by tests only).
- NOT RUN: live search + reveal in the browser (spends AI credits / earlier HTTP 402), Apollo adapter live (not connected), second tenant.
- Risks: 39 older web rows were marked revealed at search time with unchecked emails before this phase; they are left as-is (status "public unverified") — owner decision whether to re-check them. Stricter rules will reveal fewer contacts.
- Next-phase prerequisites: decision on the 39 legacy rows; AI credits for a live reveal test; Apollo connection.

## Phase 4 — Research truth, explainable scoring, claim verification (2026-10-13)

- New files: `src/lib/evidence.ts` (structured evidence, fact/inference/no-data, negative-claim downgrade, freshness), `src/lib/scoring.ts` (rubric v2026-10-v1, Fit 30/Need 25/Timing 15/Reachability 15/Evidence 15, safe weight normalization, missing parts redistributed, deterministic), `src/lib/claim-check.ts` (rule verifier pass/flag/fail, `CLAIM_GATE` flag), `src/lib/claim-check.server.ts` (loads proof: evidence, approved artifacts, service proof, sourced titles), `src/lib/scoring.functions.ts` (get/set weights per account or client workspace), `src/components/score-reasons.tsx`, `src/lib/__tests__/truth.test.ts`.
- Changed: `scrape.server.ts` (records fetched URL chain + capture time; stronger untrusted-source note), `ai.server.ts` (schema asks for ids/url/excerpt/score_components; validateReport keeps old shape), `analysis.functions.ts` (code-computed score stored as `score_breakdown`, `evidence_items`, `model_opportunity_score`; drafts claim-checked on analysis, regenerate (max 2 attempts) and save), `workflow.functions.ts` (mark-sent blocked on failed check), `agents/agents.server.ts` (Verifier runs claim check first; critical failures force REVISION REQUIRED with failing claims in message meta; existing 2-round cap), `prospects.$id.tsx` (reason cards, evidence excerpt/capture date, draft check note, clear block message).
- Migration: `0015_scoring_weights_claim_checks` — nullable `client_workspaces.score_weights`, `profiles.scoring_weights`, `outreach_messages.verification`. Rollback: ignore columns; set `CLAIM_GATE=false`.
- Verified: typecheck PASS; vitest 47/47 PASS (11 new: adversarial page text, unfetched/404 source, negative-claim downgrade, reproducibility, weight normalization, missing-evidence not penalized, unproven concept/audit/client, social metrics, fake title, conditional rewrite, send block).
- NOT RUN: live analysis/regenerate in browser (spends AI credits; gateway previously 402); reason cards appear only on new analyses; live Rover Team mission with the code-side check.
- Known limits: rule-based checker is English-only and pattern-based (may miss paraphrases or over-flag); no weights editor UI yet (server functions exist); existing prospects keep old model scores until re-analysed; user-notes-only facts are treated as inference.
- Next-phase prerequisites: AI credits for a live run; decide whether to add a weights editor to Settings/workspace.

## Phase 5 — Structured agency memory and client workspaces (2026-10-14)
- Migration: drizzle/migrations/0016_offers.sql (`public.offers`, owner-only SELECT RLS, writes via server fns; backfill copied 47/47 user_services, originals untouched).
- Files: src/lib/offers.ts, offers.server.ts, offers.functions.ts, components/offers-panel.tsx, __tests__/offers.test.ts; edited analysis.functions.ts, ai.server.ts (prompt: only confirmed offers), agents/agents.server.ts, claim-check.server.ts, profile.functions.ts (name-level sync, no more delete-all), prospectiq.ts, routes settings.tsx, prospects.$id.tsx.
- Verified: 54/54 unit tests, typecheck clean, backfill counts, browser render of Offers tab + template wizard.
- NOT RUN: cross-account DB read test (sandbox cannot switch role; policy `auth.uid() = user_id` inspected), live analysis with filtered recommendations (AI credits), save/confirm click-through.
- Deferred (needs approval): team roles owner/admin/member/viewer.
- Risk: after offer cards exist, editing the My Services chips no longer affects recommendations (Offers tab is source of truth).

## Phase 6 — Safe multi-agent orchestration (2026-10-14)
- Migration: drizzle/migrations/0017_agent_trace.sql (`agent_traces` owner-only SELECT RLS, service-role writes; `agent_tasks.attempts`, `last_error_code`).
- Files: new src/lib/agents/policy.ts, src/lib/agents/__tests__/policy.test.ts; edited agents/agents.server.ts (timeouts, token capture, policy checks, budgets, traces, parallel read steps via pickRunnable, attempt-capped retries), agents.functions.ts (Verifier approval/send gate, edit triggers re-check, retry resets attempts, getMissionTrace), components/rover-team.tsx (Timeline dialog, blocked-approve reason).
- Flag: ENFORCE_AGENT_POLICY=true in policy.ts.
- Verified: 68/68 unit tests (14 new, AI provider mocked only in tests), typecheck clean, Timeline renders on an existing mission (pre-Phase-6 missions show steps but no recorded actions).
- NOT RUN: live mission with new traces (AI credits), cross-account trace read (policy inspected), background runner on published site.
- Risks: per-agent budget 6 AI calls/mission may be tight for long revision loops (escalates to user); token counts depend on provider reporting; cost in currency not available from provider, shown as tokens.

## Phase 7 — Channel-aware outreach and safe delivery (2026-10-14) — ON HOLD
- No code changes. Owner decisions recorded: Gmail per-user mailbox, 50/day cap, max 3 follow-ups, real sending behind an OFF flag pending legal review. Gmail client connection was declined, so provider sending is blocked.

## Phase 8 — Operational pipeline, CRM, tasks and meeting handoff (2026-10-14)
- Migration: drizzle/migrations/0018_pipeline_crm_entities.sql — additive prospect columns (owner_label, next_action, next_action_due, outcome, outcome_reason, stage_changed_at), agency_tasks (completed_at, kind), new tables contacts, deals (one per prospect), import_runs; owner-only SELECT RLS, writes via service role in server fns. Rollback: revert code; columns/tables stay unused.
- Files: new src/lib/crm.ts, src/lib/crm.functions.ts, src/components/crm-panel.tsx, src/components/csv-import.tsx, src/lib/__tests__/crm.test.ts; edited src/lib/prospects.functions.ts (new fields, stage_changed_at), src/lib/agency.functions.ts (kind, completed_at), routes prospects.$id.tsx (CRM card on Overview), prospects.index.tsx (Import + full pipeline export), pipeline.tsx (stage counts/conversion/avg days, owner/next action on cards).
- Verified: typecheck clean; vitest 78/78 (10 new: CSV round-trip, formula-injection guard, mapping/validation, unknown stage rejected, dedupe/idempotent keys, same-file-twice, stage analytics, .ics); browser: CRM card renders on a real prospect, no page errors.
- NOT RUN: live import commit and export click-through, pipeline analytics screenshot (page still loading at capture), second-tenant isolation (policy inspected only), task kind selector UI (server supports it; Agency page UI unchanged).
- Not built: team roles (still deferred — "owner" is a label), CRM sync (no provider access), calendar invites (user downloads .ics only).
- Risks: import runs row-by-row (max 2,000 rows), slow for large files; contact match on re-import is by exact name.

## Phase 9 — Recurring agent work and next-best-action desk (2026-10-15)
- Migration: drizzle/migrations/0019_desk_signals_scheduler.sql — new tables desk_settings, signal_monitors, signal_runs (unique monitor+local date), signals (unique user+dedupe_key), desk_alerts (quiet period/snooze/dismiss), daily_briefs (one per user per local date). Owner-only SELECT RLS; writes via service role in server fns. Rollback: remove the Work Desk section + schedule; tables stay unused.
- Files: new src/lib/desk.ts (pure queue/alert/budget/signal rules), src/lib/desk.server.ts (monitor runner), src/lib/desk.functions.ts, src/routes/api/public/desk-runner.ts (cron-secret auth), src/components/work-desk.tsx, src/lib/__tests__/desk.test.ts; edited routes dashboard.tsx (queue above action center), prospects.$id.tsx (Watch website button).
- Schedule: managed HTTP schedule `desk-signal-monitors-daily`, 03:00 UTC once a day.
- Verified: typecheck clean; vitest 93/93 (15 new: provenance on every item, opt-out, deleted prospect, false-positive, quiet period, snooze, pause/daily/monthly caps, unknown time zone, date-noise not a change, baseline-only first check, stable dedupe). Runner rejects unauthenticated calls (401).
- NOT RUN: scheduled run on the published site (needs publish), signed-in browser click-through, second-tenant isolation (policy inspected only).
- Not built: job-change signals (need a people-data provider such as Apollo); AI-written call briefs from the desk (desk links to the prospect where existing Meeting prep / Draft proposal missions run, charged once via the ledger).
- Risks: keyword-based hiring/announcement detection is English-only; homepage-only check can miss careers subpages.
