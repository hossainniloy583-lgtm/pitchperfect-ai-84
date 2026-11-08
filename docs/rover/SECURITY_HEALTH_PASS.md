# Security and health pass (before Phase 4b)

## Database (migration 0054_legacy_privilege_lockdown)
- Tables that still had the default grants: anon and PUBLIC lost everything; authenticated lost TRUNCATE/REFERENCES/TRIGGER and any SELECT/INSERT/UPDATE/DELETE that no permissive, non-`false` policy allows (computed from pg_policies). service_role holds ALL on every public table. No policy changed.
- anon keeps only INSERT on contact_messages (public contact form via the publishable key, return=minimal).
- Already locked tables (explicit or column grants, e.g. invites, channel_links) were skipped.
- Every trigger function: EXECUTE revoked from PUBLIC/anon/authenticated (firing a trigger does not check EXECUTE).
- has_role: revoked from PUBLIC/anon. Kept for authenticated because the migration tool refuses to revoke a role helper from signed-in users, although no policy or caller-scoped code uses it.
- chat_moderator: service-only (only called inside other SECURITY DEFINER functions).
- Default privileges for role postgres in public: no anon access to new tables, sequences or functions; no TRUNCATE/REFERENCES/TRIGGER for authenticated.

## Signed-in SECURITY DEFINER functions kept
- RPCs called by server functions with the caller's client: accept_workspace_invite, agent_assign_command, chat_command, chat_heartbeat, chat_list_channels, create_workspace_invite, create_workspace_org, create_workspace_space, doc_command, inbox_command, profile_command, revoke_workspace_invite, search_rate_check, set_channel_notify, work_command, work_file_command.
- RLS helpers: channel_access, channel_role, doc_access, inbox_visible, task_access, workspace_access, workspace_profile_visible, workspace_role.
- Storage policy helpers: chat_storage_access/delete/upload, doc_storage_read/upload, profile_avatar_readable, work_storage_delete/read/upload.

## Code
- Authenticated server functions in agency, analysis, profile, prospects and dashboard moved from TypeScript-only input types to zod validation.
- setScoreWeights for a client workspace now confirms ownership and writes server-side (before, the write silently did nothing).
- Chart colour styles accept only safe keys/colours; dashboard donut keys no longer use prospect industry text.
- seroval pinned to 1.6.12 (fixes serialization advisories reachable through server functions).
- Inbox thread replies open the thread panel (`thread` search param).

## Open
- zod 3.25.76 advisory is fixed only in zod 4 (major upgrade); TanStack's own zod 4.6.5 copy is build-time only.
