# Rover Agency A1a — foundation (scope, security, move tool)

Migration: `drizzle/migrations/0062_rover_agency_a1a_scope.sql` (additive only).

## Model
- Agency org = workspace org (`orgs`/`members`). Client account = `spaces` row of kind `client`.
  "Our agency" = kind `team`, `is_house = true`, created once per org by `rover_house_space` (staff only).
- New `spaces` columns: `is_house`, `brand_color`, `brand_logo_path`, `target_meetings_per_month`, `archived_at`.
- Every core table (prospects, analyses, outreach_messages, prospect_notes, prospect_activities, deals, contacts, leads,
  lead_search_jobs, lead_chats, offers, proof_items, signals, signal_monitors, desk_alerts, verifications,
  agent_missions/tasks/messages/artifacts, import_runs) has `org_id`, `space_id`:
  - `<t>_scope_chk`: both null (personal) or both set (client). Composite FK `(org_id, space_id) → spaces(org_id, id)` RESTRICT.
  - `<t>_rover_scope` trigger: child scope must equal parent scope (prospect / mission / chat); scope columns change only
    inside the move RPCs (transaction-local flag).
- `daily_briefs` stays personal.

## Access
- Personal policies: unchanged, plus `org_id IS NULL` on every USING / WITH CHECK.
- Client rows: one `<t>_client_read` SELECT policy → `rover_scope_readable(org_id, space_id)`:
  staff role (owner/admin/manager/member) AND `workspace_access` (owners/admins all spaces; managers/members assigned
  spaces only). Guests: nothing. No client-side writes on client rows.
- Server writes: `rover-scope.server.ts` `resolveScope(ctx, scope, action)` checks role via `rover_scope_role`
  (read/create/edit member+, delete/move manager+), then service-role writes; personal paths use the caller's client.
- Every existing personal query filters `org_id IS NULL` so client rows never appear in personal views.

## Scoped surfaces (A1a)
Prospects list/detail/create/edit/delete, notes, outreach list/generate/save, analysis, Pipeline (list, edit, next step,
close/reopen/nurture, deals), CRM contacts/deals. Client AI context = org-wide + that space's K3 knowledge and that
space's offers/proof; never personal profile context, personal facts or another client's data.
Credits: acting user's credits through `chargeUsage(scope, user, kind, …)`.

## Personal-only for now (A1b)
Lead finder/chats/jobs, Signals/Watch/Work Desk, Verifier Court (client "mark sent" refused), Rover Team missions,
routines/playbooks/learning, CSV import/export, offers/proof editors, dashboard, Telegram, daily brief.
On a client prospect page, activity logging, star, Watch and Rover Team show a "not available for client accounts yet" note.

## Move tool
- `rover_move_to_client(ids ≤ 500, org, space)`: manager+ with access to that space; only the caller's own personal
  prospects; refuses running/planning missions; one transaction; children follow; creator kept; body-free
  `scope_moved` activity; idempotent (`already`), others' rows reported as `skipped`.
- `rover_move_to_personal(ids ≤ 500)`: owner/admin only; returns rows (and all children) to the prospect creator.
- Old Agency client workspace → chosen/created client space (≤ 500 prospects, refused before any change if larger);
  old workspace stays read-only. Personal offers/proof/confirmed facts copy only via `copyPersonalToClient`.

## Tests
- `src/lib/__tests__/agency-scope-live.test.ts` — CHECK/child guard, role matrix, A vs B, guests, cross-org,
  other users' personal rows, client knowledge context, move atomicity/idempotency/reverse, house account.
- `src/lib/__tests__/rover-scope.test.ts` — pure rules. `legacy-privileges.test.ts` — catalog checks for the above.
