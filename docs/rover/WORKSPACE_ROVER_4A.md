# Phase 4a — Rover inside the workspace

Migration `0053_workspace_rover`. Reuses the Rover Teams guardrails (`guardrails.ts`, `guardrails.server.ts`):
every workspace action resolves to an existing Teams `Action` and is decided by `decideAction` / `enforceAction`
(hard locks, global pause, plan-capped step budgets, exact-version approvals). No parallel permission system.

## @Rover in chat
- `rover.functions.ts` → `rover-chat.server.ts`. The client calls `summonRover(messageId)` after sending a message containing `@Rover`.
- Server checks: message readable through the summoner's RLS, author is the caller and `author_kind='user'` (Rover never triggers Rover), role is not guest, channel not archived, 10 summons/user/hour and 100/org/day, one running run per thread (partial unique index), one run per message.
- Intent comes only from the summoner's own words (`classifyRoverRequest`); context messages are fenced untrusted data and cannot pick the action.
- Context: `rover-reads.ts loadRoverContext` with the summoner's client — the thread plus the last 30 channel messages, filtered again to the run's channel.
- Replies are service-role messages with `author_kind='agent'`, `agent_id='rover'`, rendered as a labelled bot through ChatMarkdown.
- Each summon anchors to one hidden `agent_missions` row per user (`kind='workspace'`, excluded from Team HQ's mission list) so budgets, approvals and traces reuse the Teams tables.

| Request | Teams action | Default level in the workspace |
|---|---|---|
| answer / summarize / draft a reply | research | auto |
| create task (work_command `message_to_task`, summoner = created_by, `rover_created` activity) | task_create | auto_notify |
| create draft doc (doc_command as summoner) | draft_create | auto_notify |
| email / Telegram | send_message | ask (lock: never below ask) |
| external post | external_post | ask (lock) |
| reveal contact | contact_reveal | ask (lock) |
| delete | delete_data | never (hard lock) |
| change permissions / invite / billing | — | never (workspace hard lock) |

Workspace defaults sit beneath the summoner's own Team rules: an explicit Never in Team HQ wins (Rover refuses), Auto on a locked action still becomes Ask.
Approvals: `agent_action_approvals` row (version 1, exact body shown in the thread). Only the summoner or owner/admin/manager can approve; edited versions must be reviewed in Team HQ. An approved send is not sent — no outbound sender is connected to the workspace — and Rover says so.
Kill switch / budget / Never: Rover explains once per thread per day, later summons only show a toast.
Audit: `agent_traces` rows with `org_id`, `channel_id`, `message_id`, action, outcome and token estimates; no bodies. Run rows (`workspace_agent_runs`) hold ids and states only.

## Agents as task assignees
- `task_agent_assignees` (separate from `task_assignees`; My Work stays humans-only). Built-in specialists only; personal custom agents are not org-owned and are not listed.
- `agent_assign_command` RPC: assign / unassign (cancels pending approval and agent task) / approve_done / reject_done (assigner or manager+) / rerun. Guests refused; task access required; trigger rejects cross-org/space rows.
- Runner: `runWorkspaceAgents` inside the existing cron-secured `team-background` lease. Claims queued → running atomically, skips paused accounts, reads only the assignment's task after re-checking the assigner's space access, and writes only through the service-only `agent_task_command` (internal comments authored by the assigner with `agent_id`, tick checklist items, non-done status moves). Done-category moves stage a `stage_change` approval (always at least Ask) and wait for a human.
- Agent comments are forced internal and cannot be edited (`work_comment_agent_guard`).

## Tests
`agents/__tests__/workspace-ladder.test.ts`, `__tests__/rover-privileges.test.ts`, `__tests__/rover-live.test.ts` (mocked model; creates and removes its own fixture orgs).
