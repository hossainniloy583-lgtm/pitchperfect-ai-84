# Phase 8 — Operational pipeline, CRM, tasks and meeting handoff

## A. What exists today (inspected)
- Prospects have a single `status` from the fixed stage list (New → Reviewed → Ready to Contact → Contacted → Replied → Meeting Booked → …), set by the user or by "mark sent / reply / meeting" activity.
- Pipeline page (board by status), Agency page with client workspaces and simple tasks (title, status, due date, free-text assignee).
- Activity log per prospect (sent, reply, meeting, follow_up, stage), dashboard follow-ups list.
- Export: browser-built CSV/XLSX of prospect columns only (no contact, no deal, no activity, no stable id). No CSV import exists.
- Contacts live only on `leads` (discovery rows); there is no deal/value/outcome record.
- No CRM secrets in the project (only internal keys) — so no CRM sync this phase.
- Team roles: not built; every record is owned by one account (deferred since Phase 5).

## B. Gaps / root causes
- No owner, outcome, deal value or next-action date on prospects; stage changes are not all logged as activity.
- Contact data is not a first-class record, so moving from Discovery to Opportunity can lose who the contact is.
- Export drops ids, so re-import would duplicate; no import at all.

## C. What will change (additive only)
1. Database (one new migration, additive):
   - `prospects`: `owner_label`, `next_action`, `next_action_due`, `outcome` (won/lost/no_decision), `outcome_reason`, `stage_changed_at`.
   - New `contacts` (owner-scoped, linked to prospect, optional lead id; source + verification status copied, never invented).
   - New `deals` (one per prospect opportunity: title, value, currency, stage, expected close, outcome).
   - `agency_tasks`: `completed_at`, `kind` (call, email, meeting_prep, handoff, other).
   - Import log table `import_runs` (row counts, created/updated/skipped, errors) for idempotent re-imports keyed by Rover id or website domain.
   - Owner-only RLS + grants on every new table; writes through server functions.
2. Server: stage change function that always writes a "stage" activity (user-initiated only, never automatic beyond existing mark-sent rules); contact/deal/task CRUD; CSV export v2 (stable ids, contact, deal, next action); CSV import with preview, column mapping, dedupe, dry-run, then commit.
3. UI (inside existing pages, no redesign): Prospect workspace gets Owner / Next action / Due / Outcome fields, Contact and Deal cards; Pipeline gets stage counts, conversion between stages and time-in-stage; Agency tasks get kind, complete checkbox; Prospects page gets "Import CSV" next to export.
4. Meeting handoff: "Meeting booked" offers a handoff checklist + downloadable .ics file the user opens themselves — Rover never sends calendar invites.
5. Tests: CSV parse/mapping/dedupe/round-trip, stage transition + activity logging, deal/outcome rules, import idempotency (same file twice = no duplicates).

## D. Rollback
New columns/tables are unused if code is reverted; nothing dropped or rewritten. Existing `status` stays the source of truth for stage.

## E. Risks, checks, decisions needed
- Team roles change permissions — NOT built here unless approved; "owner" is a label only, the account still owns everything.
- CRM sync (HubSpot etc.) not built: no provider access. Can be a later phase.
- Phase 7 (Gmail sending) is still on hold.
- Acceptance: discovery lead → prospect → contact + deal → task complete with nothing lost; export → import round-trip creates zero duplicates; stage changes always logged.
