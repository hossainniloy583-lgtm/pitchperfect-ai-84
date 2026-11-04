# Workspace work Step 2a — focused privilege fix

Verified 2026-11-04.

## Cause and scope
- Effective database grants confirmed default INSERT/UPDATE/DELETE/TRUNCATE privileges on work tables and chat presence/upload tickets. Earlier chat revokes removed INSERT/UPDATE/DELETE from most chat tables but left TRUNCATE and anonymous SELECT.
- The live work test's direct-update assertion expects an error. Without revoked UPDATE, RLS can filter the update to zero rows without returning an error, violating that assertion and the server-write boundary. TRUNCATE bypasses RLS entirely.
- The historical live assertion was not rerun: this turn has no injected authenticated session. The pre-fix available suite had 424 passing tests and seven skipped live tests, not a reproducible active failure. No existing test was changed.

## Fix
- Applied `0048_workspace_work_chat_explicit_privileges.sql` to all eleven work tables and all nine chat tables introduced in 0041–0044.
- REVOKE ALL from PUBLIC, anon and authenticated; restore only authenticated SELECT on readable tables and service_role ALL on all tables. Both upload-ticket tables remain service-role only.
- No RLS policies, RPC behavior, storage policies or UI changed.
- Added twenty table-specific migration regression tests; updated root AGENTS.md with the explicit privilege rule.

## Verification
- Full suite: 444 passed, zero failed, seven skipped.
- Live database: 420 effective privilege assertions, zero failures, covering SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER for anon/authenticated/service_role on all twenty tables; zero PUBLIC grants remain.
- Preview build log: build OK; `/workspace` HTTP 200.
- No new fixtures created; zero leftover `work-2a-fixture` / `work-2a-foreign-fixture` organizations.
- NOT RUN: seven session-dependent live tests, browser flows (deferred), published checks. A separate typecheck result is not exposed in the current automatic diagnostics; no manual build/typecheck was run.