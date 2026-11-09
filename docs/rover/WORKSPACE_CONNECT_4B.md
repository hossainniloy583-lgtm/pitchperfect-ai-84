# Phase 4b — Connecting Rover to the workspace

## Sharing pipeline / Verifier Court updates (opt-in, per person)
- `update_shares` (owner SELECT only; writes via `connect_command` `share_set` / `share_off`). Off by default.
- Channel must pass `share_channel_allowed`: public/private, not archived, caller is a non-guest org member and a channel member, and no guest is in the channel. Re-checked at every post, so adding a guest or archiving the channel stops cards.
- Triggers on `prospects` (status/outcome), `prospect_activities` (reply/replied) and `verifications` (verdict/version) call `share_post` inside an exception block: a failure never blocks the pipeline action.
- Cards: `author_kind='system'`, `agent_id='pipeline_updates'`, no author. Card JSON holds only type, event, owner_id, prospect_id, company, stage, verdict/draft kind, and deal value/currency only when ticked. Client renders through `readCard` (strict allowlist); "Open in Pipeline" shows only to the owner and the pipeline itself is owner-scoped.
- Dedupe via `update_share_log (user_id, dedupe_key)`; cap 30/user/UTC day under a per-user advisory lock (0057).

## Link previews
- First 2 http/https links of the author's own message, requested after send/edit (`requestLinkPreviews`).
- `link-safety.ts`: scheme, credentials, standard ports only, internal names (localhost, *.local, *.internal, metadata hosts, single-label), and IPv4/IPv6 private, loopback, link-local, CGNAT, multicast, metadata, mapped, NAT64 and 6to4 ranges.
- `link-preview.server.ts`: DNS-over-HTTPS resolution, every address must be public; manual redirects re-checked, max 3; 3 s timeout; 512 KB cap (declared and streamed); HTML only; htmlparser2 reads og:/twitter: tags and `<title>`, text stored plain; images kept only if https and public.
- Cache: `link_preview_cache` (service-only), 24 h (failures 1 h). Rate limit 60 fetches/org/minute. Org switch in `org_settings` (owner/admin). Author can remove a message's previews (`remove_preview`), which sticks.
- Residual risk: Workers `fetch` resolves DNS again, so the address cannot be pinned to the one checked (DNS rebinding). On the published runtime outbound requests leave through Cloudflare's network, not a private network.

## Daily brief
- `workspace-brief.server.ts`: per-user Rover DM (`dm_key = rover:<uid>`, only member is the user). People cannot post there (chat guard); reactions work.
- Content only from the user's own: tasks due today/overdue in that org (assigned to them, readable to them), unread mentions, pipeline next steps, pending approvals.
- 8:00 in the profile timezone via the cron-secured routines runner; once per user per day (`workspace_brief_log`, service-only); off switch in notification settings; manual "Send today's brief now"; guests never get one; Team pause/budget via `enforceAction`.

## Agency client workspaces → client spaces
- `moveAgencyWorkspace`: caller must be manager+ in the target org; reuses a same-name client space only if the caller can already see it, otherwise creates one; copies only the caller's own Agency tasks into an "Imported" list with mapped statuses and original created dates; idempotent via `tasks.legacy_agency_task_id`.
- Old workspace becomes read-only (save/delete/task/assign-prospect refused) with a banner, "Open client space" and "Invite your client as a guest". No one is invited automatically.
