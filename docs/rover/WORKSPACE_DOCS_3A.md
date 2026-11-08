# Workspace Docs — Phase 3a

Migration `0051_workspace_space_docs` extends `space_docs` in place (no parallel table).

## Data
- `space_docs`: + parent_id (max depth 3), icon (one emoji), body_json (≤ 500 KB), body_text and image_paths (trigger-derived), client_visible, updated_by/updated_at (content changes only), archived_at, position. `body` is deprecated.
- `doc_versions`: snapshot on save; a new version at most every 2 minutes (the newest snapshot inside the window is refreshed); forced on create, restore and sharing; last 50 kept. `client_visible` records whether the page was shared at snapshot time.
- `doc_templates`: org templates plus four built-ins (Meeting notes, Project brief, Client update, SOP; org_id null, fixed ids).
- `doc_links`: doc → task or doc, rebuilt from `taskLink` / `docLink` nodes on every write.
- `doc_activity`: body-free audit (id, doc_id, org_id, actor_id, kind, created_at). The old title-writing `doc_activity` trigger to `space_activity` was dropped because guests can read that table.
- `doc_uploads`: service-only image upload tickets (`{org}/docs/{doc}/{uuid}-{name}` in `workspace-files`).

## Policies
- All six tables: `REVOKE ALL … FROM PUBLIC, anon, authenticated`; `GRANT SELECT … TO authenticated` (except `doc_uploads`); `GRANT ALL … TO service_role`. No client write policies.
- Reads: `doc_access(doc)` = workspace_access + (non-guest, or guest in their one client space and the page and every ancestor client_visible). Versions additionally require `client_visible` snapshots for guests. Templates: built-ins or org members except guests. Links require access to both ends.
- Writes: `doc_command(action, data)` only. Guests refused. Members+ create/save/move/reorder/restore/upload. Managers+ archive/unarchive, toggle client_visible (also on create) and manage templates. Archived pages are read-only.
- Body allowlist (`doc_check_node`, mirrored in `src/lib/docs.ts`): doc, paragraph, heading 1–3, bullet/ordered/task lists, blockquote, code block, horizontal rule, hard break (Shift+Enter line break), image, table/row/header/cell, text, mention, taskLink, docLink; marks bold, italic, underline, strike, code, link (http/https/mailto). Unknown nodes, fields, attributes and marks are rejected.
- Images must be attached `doc_uploads` paths of the same org; storage read via `doc_storage_read`, upload via `doc_storage_upload`; signed URLs last 10 minutes.
- Mentions need `work_person_access`; task links need same-org `task_access`; page links need same-org `doc_access`.
- Rate limits: 30 saves (create/save/restore) per user per minute, 60 other writes per minute, 30 image uploads per hour.
- Realtime: `doc_changed` with `{docId, spaceId}` only on the per-user private topic; clients refetch through RLS. Guests are notified only for shared pages.

## Tests
`docs.test.ts` (allowlist, image org, icons, tree depth, version throttling/cap, notices), `docs-privileges.test.ts` (grant order, no write policies, private helpers, body-free notice/audit, idempotent DDL), `docs-live.test.ts` (roles, guest visibility incl. versions, allowlist via RPC, image org/upload/signed URL, links/mentions, depth, versions/cap/restore, rate limit, cross-org, backfill idempotency).
