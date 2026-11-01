# Workspace chat leftovers and work foundations

## Chat completion
- Add caller-only channel notification settings and connect them to the existing channel menu.
- Verify threads, image/PDF upload, pins, saved messages, DM creation, search and archived channels at 1280px and 390px; remove fixtures.

## Step 2a — no new task UI
- Add lists, statuses, tasks/subtasks, assignees, watchers, checklist, comments, attachments, activity and message links.
- Initialize every existing/new space with General and To do/In progress/Review/Done. Copy legacy tasks idempotently, retaining author/status; keep the legacy view readable and reject writes after migration.
- Add authenticated work functions for all requested reads, filters, cursor paging and actions, including My Work and message-to-task with a system thread reply.

## Security and technical details
- Database-enforced workspace scope, member-or-higher writes, manager-or-higher list archival/status administration, guest-visible tasks and noninternal comments only.
- Validate assignees/mentions, one-level subtasks, same-space links, status category minimums and 60 task writes/20 comments per minute.
- Extend private workspace-files authorization to task-bound paths with existing type/size limits and ten-minute read URLs.
- Emit private per-user ID-only task notices; refetch through RLS, never publish raw task rows.
- Add behavior and SQL policy tests plus live checks where available; run full suite and inspect automatic type/build results.

## Assumptions
- “Change statuses” for managers means configuring status definitions; members can move tasks between existing statuses.
- Legacy tasks remain visible in the old screen, but create/edit actions are unavailable until Step 2b replaces that screen, as requested.
- Prospect links are allowed only when the caller can access the prospect; they do not grant colleagues access to private prospect data.

## Completion report
Summarize exact policies, verification results and anything not run; update architecture/verification notes and clean fixtures.