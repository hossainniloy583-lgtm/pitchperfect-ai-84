# Knowledge K3 — team (workspace org) knowledge

Migration `0060_knowledge_k3_org` (additive; personal K1/K2 rows and policies unchanged).

## Ownership
- `business_facts`, `knowledge_sources`, `knowledge_chunks`: exactly one owner — `user_id` (personal) XOR `org_id` (team). `space_id` only with `org_id`; `workspace_id` only with `user_id`.
- Trigger `knowledge_org_scope_guard` (service-only): a space must belong to the row's org; chunks must match their source's owner and scope.

## Access
- Signed-in users hold SELECT only on the three tables; all writes go through `org-knowledge.server.ts` with the service role **after** the caller's own `workspace_role` / `workspace_access` checks (caller RLS client). Ids for the org/space always come from the stored row, never the request.
- Read policy: non-guest role in the org, plus space access for space-scoped rows. Confirmed facts for readers; proposed facts only for owners/admins and the suggester.
- owner/admin: create, correct (new revision), archive, review suggestions, publish, remove sources. manager/member: read + suggest. guest: nothing.
- Org files: `knowledge-files/org/{org_id}/{source_id}`; storage SELECT policy `knowledge_files_org_read` via `org_knowledge_file_readable`; no client write policy.
- `knowledge_search_org` is SECURITY INVOKER, so RLS decides what passages a caller sees.
- Publish/suggest share a 60/hour per-user limit. Activity entries are body-free.

## Publishing
- "Share with team" copies a confirmed personal fact, or a ready personal source with its chunks and file, into the org (`published_from` points to the original). Later personal edits never change the copy. Re-publishing the same original is idempotent.

## Retrieval (`knowledge-context.server.ts`)
- `mode: "org"` (workspace @Rover, task agents): org-wide + the one space only; never personal knowledge. @Rover reads with the summoner's RLS client; task agents use org/space-filtered service reads after `work_person_access` (non-guest, space access).
- Personal features (default): user's own company + one client, plus org-wide knowledge **only** when `profiles.knowledge_use_org` is on and the user belongs to exactly one non-guest org. Personal facts win on same section + label; team items rank lower and are tagged `(team)`.
- Receipts: team items show "Team ·" and link to `/knowledge?scope=<org>`. Lead finder results store `lead_chat_messages.used_knowledge`; manager daily briefs keep ids in `items.used_knowledge`.

## UI
- `/knowledge`: "My knowledge / Team: <org>" switch; team Facts / Library / Suggestions / Ask; "Share with team" on personal facts and sources; opt-in switch on Overview.
- `/workspace` space view: Knowledge tab (hidden for guests) showing org-wide + that space.
- @Rover "not in your knowledge" → "Suggest for team knowledge" (owner/admin review).

## Tests
- `knowledge-k3.test.ts` (roles, opt-in, conflict merge), `knowledge-k3-live.test.ts` (fixture orgs: role/space/guest RLS, server-only writes, one owner, copies, suggestions, context isolation, opt-in, files, search), K3 catalog block in `legacy-privileges.test.ts`.

## Knowledge polish (0061)

- **Direct team sources.** Owners/admins add uploads, websites, pasted text and workspace-doc snapshots straight into the team Library (`org-sources.server.ts`), workspace-wide or one client space. Files: `knowledge-files/org/{org_id}/{source_id}`. Same K1 extraction, chunking, quote-verified suggestions (as proposed *team* facts).
- **Org quota.** `knowledge_reserve_org_source` (service-only, per-org advisory lock): 300 sources / 200 MB per org, suggestions included; real size re-checked after upload/crawl. 20 adds/hour per person.
- **Member suggestions.** Managers/members create `status = 'proposed'` sources: website addresses or a text/doc snapshot are kept in `pending`; uploads are type/size checked only. Nothing is crawled, extracted, chunked or searchable until an owner/admin approves (atomic claim; second review refused). Reject = `rejected` + soft delete + file removed. Proposed rows and files are visible only to owners/admins and the suggester (policy + `org_knowledge_file_readable`).
- **Task-agent receipts.** `task_comments.used_knowledge` (citation ids, CHECK: only agent comments). `agent_task_command` stores `usedKnowledge`; the result comment shows the chip; uses are logged as `task_comment`.
- **Tests.** `knowledge-team-sources.test.ts` (rules + SQL contract), `knowledge-team-sources-live.test.ts` (fixtures: add vs suggest, review, quotas, files, Ask in a space, receipts). Live DB tests run serially (`vitest.config.ts`).
