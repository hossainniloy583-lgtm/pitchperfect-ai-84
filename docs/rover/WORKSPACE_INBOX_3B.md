# Workspace Phase 3b — Inbox, global search, profiles

Migration: `drizzle/migrations/0052_workspace_inbox_profiles_search.sql`.

## Inbox
- `notifications`: id, org_id, user_id, kind, subject_type (message | task | task_comment | doc), subject_id, actor_id, space_id, dedupe_key, created_at, read_at, archived_at. No bodies or titles.
- Created only by `inbox_notify` (service/trigger only): skips the actor, non-members, muted kinds and anyone `inbox_user_can_read` refuses; `UNIQUE(user_id, dedupe_key)` makes every source idempotent.
- Sources: chat mentions (level all/mentions), DMs and thread replies on threads you posted in (level all); task assigned; comments to assignees/watchers/mentioned (internal comments never reach guests); status changes to watchers; new doc @mentions (once per person/doc/day); docs made client-visible to that space's guests; hourly `/api/public/inbox-due-runner` (cron secret) for open tasks due today/overdue in each assignee's timezone (once per task/person/local day).
- RLS: `user_id = auth.uid() AND inbox_visible(subject_type, subject_id)` — losing access hides the row; previews are fetched through normal RLS reads.
- Writes: `inbox_command` (read, unread, read_all, archive, settings), caller-own, 60/min.
- Quiet hours (profile timezone) keep items in the inbox but suppress the live `inbox_changed` notice. Email digest is stored only.

## Search
`search` → `runSearch` on the caller's RLS client; escaped ILIKE (`\ % _`, `*` dropped) with trigram GIN indexes; 20 per type; q ≤ 100; `search_rate_check` = 30/min/user. Highlights render as text nodes.

## Profiles
`workspace_profiles` (display name, title, timezone, status emoji/text/expiry, avatar path). Visible to yourself, to non-guests in any shared org, and to guests only for people sharing their client space. Writes via `profile_command`. Avatars: PNG/JPEG/WebP/GIF ≤ 2 MB, magic bytes must match the declared type, stored by the server at `{user_id}/avatar` in private `profile-avatars` (no client write policy), 10-minute signed URLs. Emails never reach guests.

## Not done
- Real email digests (preference only). Thread-reply items open the channel at the thread's root message rather than the thread panel.
