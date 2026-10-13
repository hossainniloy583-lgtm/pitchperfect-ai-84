# Rover AI Employee — Phase 1

The spec has four phases. This plan covers only Phase 1, built on top of the existing Rover Team. Nothing gets rewritten, and no existing data or features are removed. Phases 2–4 come later, each with its own plan.

## Current state (from reading the code)

- **Already built:** the agent list (Lead, Scout, Researcher, Strategist, Writer, Verifier), missions with tasks, messages, outputs, sources and usage records, the Verifier's repair loop (max 2 rounds), approval-gated outputs, and a background runner. The runner is woken by the database when a mission starts and re-wakes itself while work remains.
- **Partly built:** background running. It only works on the published site and has never been tested end-to-end by closing the tab. Agency context is a flat set of fields with no record of where each fact came from, how old it is or who it applies to.
- **Missing:** Business Brain with source tracking and View/Edit/Forget/Correct, editable agent names and photos (Agent Studio), an Account Manager agent, a proposal output, a Work Desk home screen, playbooks, routines, connectors and computer use.
- **Blocked outside Rover:** the AI service returned "out of credits" (402) earlier. Apollo is not connected in this workspace. Paid checkout is deferred.

## What Phase 1 delivers

1. **Business Brain** (Knowledge page)
   - Structured facts grouped by section: identity, goals and time zone, services and offers (deliverables, exclusions, price ranges, capacity), ideal client and disqualifiers, do-not-contact list, proof and case studies, tone, sales process, and approval preferences.
   - Every fact records its source (typed in, website review, or document), its status (proposed or confirmed), when it was last checked, its revision number, and its scope (company-wide or one client workspace).
   - Each fact has View, Edit, Correct and Forget controls. A correction creates a new revision, so old mission records stay unchanged.
   - "Propose from my website" fetches the site using the existing safe page fetcher, then suggests facts with their source. Nothing is used until you confirm it.
   - Agents only receive confirmed facts that are company-wide or belong to the prospect's own client workspace. Facts from one client workspace are never shown to another.
   - Your existing agency context is shown as the starting facts, so nothing is lost.

2. **Editable agent identities** (Agent Studio, owners and admins only)
   - One settings file holds each agent's default name, role, description, photo, color, order and on/off state. Every part of the app reads names and photos from there.
   - You can save your own name, photo or label for any agent. Each changed agent shows an "Override" badge and a "Reset to default" button.
   - Photos are uploaded to private storage. Only PNG, JPEG or WebP up to 2 MB is accepted, and agents without a photo show their initials.
   - Each mission message keeps a record of the name and photo used at the time. Renaming an agent never touches its ID, missions or permissions.
   - Turning off an agent is blocked while it has an active task.
   - Adds an **Account Manager** agent, which handles follow-up tasks, the next action and won-deal handoff drafts.

3. **Missions produce saved work**
   - New "Proposal" and "Account brief" outputs, built only from your confirmed services and prices. If a required detail (such as pricing) is missing, the mission stops with "Needs input" instead of guessing.
   - Mission statuses gain "Waiting for approval" and "Partially completed". A task waiting for approval no longer shows as done.
   - Rover picks the smallest set of agents each goal needs, instead of always using the whole team.
   - Each task records its tool use and any external result, so "Done" always links to a saved output.

4. **Work Desk** (the dashboard, rearranged)
   - Ask Rover, active missions, "Needs your decision" (approvals waiting across all prospects), recent outputs and the next action. Existing dashboard widgets that do this already are reused.
   - The menu is reorganized to: Work Desk, Team, Prospects/Pipeline, Knowledge, Settings. No pages are removed.

5. **Reliability and tool checks**
   - Add typecheck, test and format-check commands, keeping current strictness.
   - The js-yaml and rolldown version pins stay as they are, with the reason written down (js-yaml was pinned as a security fix).
   - Add tests for: one business's context not leaking into another's, the order of identity overrides, approvals becoming invalid after edits, and two runners not being able to claim the same task.
   - Run a real check of a mission continuing after the tab is closed. If AI credits block it, report that clearly rather than as a pass.

## Not in Phase 1 (planned for later)

Recurring routines and playbooks, connected email or calendar, sending replies, automatic multi-step actions, and computer use. These need a reliable one-time workflow and real connected accounts first.

## Technical details

- Migration 0010 (additive only):
  - `business_facts` (id, user_id, workspace_id null, section, key, value jsonb, source_kind, source_ref, status, revision, supersedes_id, confirmed_at, checked_at, forgotten_at), with owner-only row security.
  - `agent_identity_overrides` (user_id, agent_id, display_name, role_label, avatar_path, accent, enabled, updated_at).
  - Agent tables get the columns `identity_snapshot jsonb`, `approval_version int`, `depends_on uuid[]` and `claim_expires_at`.
  - A private `agent-avatars` storage bucket, with owner-folder policies.
- `src/lib/agents/identity.ts` (safe for the browser): stores the default identities, and `resolveAgent(id, overrides)` checks overrides first, then defaults, then initials. `registry.ts` re-exports it so existing imports keep working.
- Server-side tool permissions and prompts stay in `agents.server.ts`, linked by stable agent ID.
- `src/lib/brain.functions.ts`: list, propose-from-site, confirm, correct (new revision) and forget. `brain.server.ts` `retrieveContext(userId, workspaceId, sections)` is used by the orchestrator in place of the raw `ai_context`.
- Approvals store a hash of the content and version. Any edit increases the version, and an approval for an older version is rejected on the server.
- Task claims use `UPDATE ... WHERE status='queued' OR claim_expires_at < now() RETURNING`, an atomic step that stops two runners taking the same task.
- Update AGENTS.md, README and roadmap.md.
