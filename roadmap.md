# Roadmap

## Prospects P3 — people
- [ ] A. Model, deterministic/verbatim extraction, safe billing, privacy/lifecycle, unit tests; clean type/build; commit
- [ ] B. Committee UI/list sort, fixture live/browser checks; clean type/build; commit
- [ ] Final type/unit/live groups separately, preview, zero fixture orgs/users; no edits after sequence

## Prospects P2 — deep research
- [ ] A. Scoped runs/signals, crawl limits/robots/SSRF, modes, scores, source verifier and credit-safe server logic; unit tests; clean type/build; commit
- [ ] B. Research section, Fit/Timing list sorts, fixture live/browser tests; clean type/build; commit
- [ ] Final unit and every live group separately, preview confirmation and zero fixtures (no edits after final sequence)


## Prospects P1 — team and volume foundation (current)
- [x] 1. Server-side 50-row keyset list, search, filters, counts and sorts; 5,000-fixture tests pass under 500 ms; preserve Pipeline
- [x] 2. Personal/private client/shared saved views, five built-ins and URL state; isolation/role/filter live tests passed
- [x] 3. Real scoped assignees, bulk/round-robin, owner-label notes and body-free notices; live security tests passed
- [x] 4. Account tags and typed custom fields across list, filters, import/export and printable PDF
- [x] 5. Scoped detection, manual-create and per-row CSV choices, atomic all-child merge RPC, possible-duplicates view and Team match reuse
- [x] 6. Free-text industry/country with full-country and account suggestions, case/plural normalization and website-domain saves
- [x] 7. Durable 500-item bulk analyze/assign/tag/stage/move/delete jobs, credit-safe item charging, progress, cancel and secured minute runner
- [x] 8. Three-tab prospect page, stacked side panel, merged filterable timeline and Team sheet
- [x] 9. Free starring and first-three-full-reports monthly gate with later summaries and upgrade prompts
- [x] Fix UI search request regression and test the server handler plus cursor reset for every filter
- [x] Existing case/plural industry normalization completed by the user; no real-data update or prospect merge performed by the agent
- [x] Bulk-worker applyScope fix already committed in 6cd220d; clean type check verified
- [x] Merge refuses missing auth.uid and member/missing scope roles; fixture live regression passed 4/4; fail-closed migration
- [ ] Final type/build, unit and every live group; fixture browser 1280/390 passed with stubbed background analysis and empty-tag merge fix; zero fixtures

## Agency close-out — live worker isolation and final verification (current)
- [x] Timed all seven enterprise files independently: A5a/A5b files passed in 29–39s; legacy privileges alone reproduced the worker timeout after 21 passing assertions
- [x] Root cause: serial execFileSync psql catalog calls blocked the worker event loop for ~60s; converted to async execFile with all 21 assertions unchanged, then passed without worker errors
- [x] Split agency into scope, credits (A2), operations (A4), security (A5a), and API (A5b + privileges)
- [ ] Commit fixes, then run clean type/build, unit + all nine live groups without intervening edits
- [ ] Confirm zero fixture orgs/users and commit

## Agency A5b — API, SSO, security pack and Telegram
- [x] 1. Org API keys, scoped read-only v1 endpoints, signed outbound webhooks, delivery runner and API docs; 13 focused unit + 2 live API + 21 privilege tests passed; schedule active
- [x] 2. Managed Google/Microsoft SSO, SAML-on-request note, SSO-only staff enforcement and safe domain auto-join; 5 focused unit + 3 live SSO + 21 privilege tests passed
- [x] 3. Settings-derived Security page and downloadable procurement PDF; tests and commit 84f3d77; visual PDF QA and balanced layout ee8bfcb
- [x] 4. Personal/org Telegram opt-in, one-time linking and body-free agency alerts; mocked tests and commit ee6eadb
- [x] Fixture browser checks at 1280/390: API create/call/revoke, signed report.shared delivery, private-IP refusal, Security PDF, Telegram not configured; cleanup in finally, zero fixtures
- [ ] Final clean type/build, unit + five live groups without intervening edits, zero fixtures, commit

## Agency A5a — enterprise trust
- [x] Preview HTTP 200; missed court/team live group rerun with session: 5 passed, 0 skipped
- [x] 1. Built-in TOTP enrollment, org AAL2 requirements, server middleware/RPC enforcement and owner lockout prevention; tests passed
- [x] 2. Append-only org audit events, owner/admin filters and audited CSV export; tests passed
- [x] 3. Configurable bounded retention for audit/sync/notifications/expired report links, secured daily runner and audit counts; focused unit/live tests passed
- [x] 4. Personal/org/client suppression lists, CSV import and enforcement across leads/send/approval/HubSpot/agents; focused unit/live tests passed
- [x] Fixture browser checks at 1280/390, cleanup and zero fixtures
- [ ] Final clean type/build, unit + five live groups without intervening edits, zero fixtures, commit

## Agency A4b — sending, HubSpot and portal domains
- [x] Missed A4a court/team live group: 5 passed, 0 skipped
- [x] 1. Client sending identities, scoped selection, verified-domain send gate and identity-bound approvals; tests, commit
- [x] 2. Per-client HubSpot OAuth/token vault, opt-in one-way push, mappings, idempotent manual/scheduled sync and logs; mocked tests, commit
- [x] 2a. Fail closed without the token-encryption key; add missing-key unit coverage
- [x] 3. Agency portal custom domain TXT verification and host branding; mocked tests, commit
- [x] Fixture browser flow at 1280/390: identities, mocked HubSpot, pending domain and mobile tabs
- [x] HubSpot settings read POST change type-checked; already committed in d7e0944
- [x] Extend shared/browser cleanup for Rover and A4b rows; six leftover browser orgs/users removed
- [ ] Final clean type/build, unit + five live groups without intervening edits, zero fixtures, commit

## Agency A4a — operations at scale
- [x] Part 1: teardown committed (23d32f7); 722 unit + 60 live passed, 5 skipped; zero fixtures confirmed by user
- [x] 1. Extend org playbooks per client, inject only the assigned playbook with K3 context, isolation/role tests, commit
- [x] 2. Optional manager/client approval chains, body-hash binding, edit reset and no self-approval; tests, commit
- [x] 3. Per-client Team guardrails, caps, budget, kill switch and body-free audit; org hard locks win; tests, commit
- [x] 4. Reply/report SLA targets and count-only risk on Clients and weekly brief; tests, commit
- [x] 5. Clients Playbook/Approvals/Guardrails tabs, at-risk badges and 390px layout; commit
- [x] Fixture browser flow at 1280/390, cleanup and zero fixture orgs/users
- [x] Final clean type/build, unit + five live groups without intervening edits, zero fixtures, commit

## Agency A3
- [x] Fix minute-boundary live rate-limit test and rerun chat/work (4 passed, 1 skipped)
- [x] Snapshot-only guest portal, branding fallback, shared docs/tasks/chat; guest shell redirect and server endpoint/core read restrictions
- [x] Staff share lead/draft snapshots; hash-bound guest decisions, internal rejection notes and staff notices; fixture browser 1280/390
- [x] Report snapshots, draft-only scheduling, PDF and revocable public links
- [x] Harden explicit snapshot item RLS and test direct foreign/unshared guest reads
- [x] Split portal/report live tests; batch independent slow RPC loops without dropping coverage
- [x] Replace Clients per-client checks/people/logo reads with caller-scoped aggregate and batched signing (baseline: 8.26s, 25 requests for 3 clients)
- [ ] Final unit + five live groups with no edits between; fixture cleanup
- [x] Priority security tests and approval browser checks; fixture cleanup required after final suites
- [x] Reports browser 1280/390: three-client fixture agency, complete onboarding first, create/share, guest PDF, public link/no contacts/revoke; fixtures cleaned
- [x] Typecheck clean; initial stall reproduced as fixture onboarding redirect, not a stuck Clients query

## Phase 4b — Connect Rover to the workspace
- [x] Prospects table: min widths, ellipsis + tooltip, horizontal scroll; checked 1280/390
- [x] has_role server-only (no policy uses it) — migration 0055
- [x] Opt-in pipeline/Court update cards in one non-guest channel (settings, triggers, dedupe, 30/day locked cap, never blocks) — 0056/0057
- [x] Link previews: SSRF-checked fetcher, 24h service-only cache, 60/org/min, org toggle, author remove
- [x] Daily brief in a read-only Rover DM (own data, timezone, once/day, off switch, manual send)
- [x] Move old Agency client workspace into a client space (idempotent, own rows, read-only banner)
- [x] Tests (sharing, guest refusal, SSRF, brief, import, isolation); full suite, type check
- [x] Browser 1280/390: card, preview, brief, move; fixtures cleaned; notes
- [ ] Later: pin preview fetch to the checked IP (DNS rebinding) if the runtime ever allows it; published cron brief run

## Phase 3b — Inbox, global search, profiles
- [x] Migration 0052: notifications (body-free), settings, workspace profiles, fan-out triggers, due job, caller-own commands, search rate limit, trigram indexes; private avatar bucket
- [x] Server functions: inbox list/count/read/archive/settings, search, people/profile/avatar; hourly cron-secured due runner + schedule
- [x] UI: rail Inbox + badge, inbox list/filters/bulk, settings sheet, ⌘K global search, profile sheet, shared people hook in chat/tasks/pickers
- [x] Tests: fan-out rules, no bodies, owner-only, due idempotency + cron auth, search scope/escaping/rate limit, profile/avatar/emails, isolation
- [x] Full suite, type check, build; browser checks 1280/390; fixtures cleaned

## Phase 3a — Space Docs
- [x] Migration: extend space_docs (tree, body_json, visibility, archive), versions, templates (4 built-in), links, activity, image uploads; doc_access RLS; doc_command RPC; body allowlist; notices; explicit revokes
- [x] Server functions + pure helpers (docs.ts / docs.functions.ts)
- [x] Docs UI: tree, Tiptap editor (slash menu, mentions, autosave, history, conflict notice), read-only, mobile sheet
- [x] Tests: role reads incl. guest versions, write/archive, allowlist, image org, version throttle/cap, rate limit, notices, isolation, idempotency
- [x] Full suite, type check, preview build; browser check 1280/390; fixture cleanup; notes

## Task read fix, remaining browser checks and fixtures
- [x] Replace ambiguous subtask self-embed with RLS-scoped parent_id count; live test for 2 subtasks
- [x] Browser checks 1280/390: task create, Board move (menu + drag), panel checklist/comment/assignee, Calendar date, My Work, DM, archive banner
- [x] Fix exposed bugs: readable task history, single page landmark, mobile agenda shows only days with tasks, DM header icon
- [x] Remove browser-work-regression fixture org (0 fixture orgs remain)
- [x] Full suite 460 passed / 5 skipped; type check clean; preview build OK

## Work child-trigger regression and deferred browser checks
- [ ] Replace heterogeneous child-trigger conditions with nested branches; audit sibling triggers
- [ ] Add live member assignment/watcher and guest-assignee rejection coverage
- [x] Diagnose blank Workspace with console, page errors and network evidence
- [x] Run deferred chat/tasks checks at 1280/390; clean fixtures
- [x] Run full suite, confirm automatic type/build and update notes

## Workspace work — Step 2b-ii
- [ ] Add Calendar month/week/agenda, optimistic due-date moves and no-date tray
- [ ] Add manager-only status editor and chat message→task dialog/chip/panel
- [ ] Replace legacy Space task UI; verify space_tasks counts without re-migrating
- [ ] Add calendar/status helper tests; run full suite and clean type/build
- [x] Run signed-in chat/task browser flows at 1280/390, clean fixtures and update notes

## Workspace work — Step 2b-i
- [ ] Fix preview type errors and reuse chat display names in scoped people reads
- [ ] Build per-space Tasks List/Board, filters, quick-add, task panel and My Work
- [ ] Add task notice invalidation, accessibility, empty states and helper tests
- [ ] Run full suite, confirm clean type/build, clean fixtures and update notes
- Deferred: Calendar, custom status editor, chat message→task, old Space migration and chat browser checks

## Focused Step 2a direct-write fix
- [x] Confirm default work/chat client privileges and apply explicit revoke/read-only/service-only grants
- [x] Run privilege regression/full suite (444 passed, 7 skipped), verify 420 database grants and clean preview build, update work notes
- NOT RUN: session-dependent direct-write test and separate typecheck confirmation; no injected session or separate automatic typecheck diagnostic

## Workspace work — Step 2a and chat leftovers
- [ ] Caller-only channel notification action and menu
- [ ] Chat interaction checks at 1280/390 and fixture cleanup
- [ ] Work schema, legacy copy/read-only transition, database authorization and private files
- [ ] Authenticated work functions and pure helpers; no new UI
- [ ] Security/behavior tests, full suite, automatic type/build checks and notes

## Workspace chat — Step 1b-ii
- [ ] Threads, files, pins/saved, permitted DM picker, members, channel menu, search and keyboard controls using existing functions only
- [ ] People-picker and file-message tests; full suite and automatic type/build checks
- [ ] Signed-in 1280/390 browser flows, fixture cleanup and verification notes

## Workspace chat — Step 1b-i
- [x] Build chat core and preserve existing Space tabs without changing security
- [x] Add safe renderer/helper tests and verify signed-in desktop/mobile send/react/edit/delete
- [x] Run full suite (377 passed, 5 existing skipped), automatic type/build clean; clean fixtures and update architecture notes
- Deferred by user: threads, upload UI, pins/saved, DM picker, search and members sheet

## Workspace chat — Step 1a
- [ ] Add schema, database write authorization, private files and realtime change publication
- [ ] Implement authenticated chat server functions and pure validation helpers (no UI/tasks)
- [ ] Test access, isolation, limits and realtime; inspect automatic type/build checks; remove fixtures and document policies

## Rover Team HQ — Phase D
- [x] Telegram private linking, secure webhook, commands, signed single-use approvals and ID-only notification outbox with bounded delivery
- [x] Channels controls and inactive Slack/WhatsApp/email cards; bot token absent, Connect disabled
- [x] Full suite 229 passed; automatic type/build OK; signed-in 1280px/390px Playbooks reorder/Manage agents forms/Channels checks, zero overflow/page errors; webhook missing/wrong secret 401
- [x] Live database cross-owner invisibility, denied browser chat-ID reads/writes, atomic linking and concurrent callback claims; all channel fixtures removed
- [ ] Live Telegram checks — blocked until TELEGRAM_BOT_TOKEN is added and endpoint published
- [x] Update A–D architecture and security documentation

## Rover Team HQ — Phase C
- [x] Playbooks: tables (agent_playbooks, playbook_versions), plan limits (Free 0, Starter 3, Pro 20, Agency 60), save-from-mission, 5 templates, editor with reorder + validation, version history/restore, archive, "/" picker + Lead chat use, routines playbook_id, step-agent validation at save and run
- [x] Learning: learned notes with provenance, draft-edit learning (1 note per 5 edits), weekly outcome summary (≥5 closed/replies, ≤2 notes), rejected-draft reasons, per-agent learning switch, PII scrubber, injection-safe, pinned user notes win, opted-out prospects excluded
- [x] Custom agents: custom_agents table, base-type policy intersection (narrow only), plan limits (Free 0, Starter 1, Pro 5, Agency 15), no Lead/Verifier cloning, @mention/playbook/routine support, roster identity, disabled-agent escalation
- [x] Polish: roster mini-rover state animations (bob/blink/grey, reduced-motion), Lead chat "/" command menu (playbooks, @agents, quick asks)
- [x] Full suite 202 passed, typecheck clean
- [x] Phase D verified 1280px/390px Playbooks tab/editor reorder and Manage agents/custom-agent form/base selection
- [ ] NOT RUN: live playbook-driven mission, weekly outcome learning with real data, cross-account isolation for Phase C tables (RLS owner-only policies in place but not browser-verified)

## Rover Team HQ — Phase B
- [x] Add record_create with shared persistence, dedupe, provenance and atomic 25-record mission cap
- [x] Add owner-scoped routines/events/runs, server plan limits, cooldown, circuit breaker and leases
- [x] Add schedule/event runner and database event triggers; preserve pause, budgets and policies
- [x] Add five off-by-default templates, Routines controls/history, roster/activity and daily brief
- [x] Full suite 173 passed, automatic type/build OK, authenticated 1280px/390px forms, plan → researcher → Verifier PASS → artifact approval; fixtures removed
- [ ] Published closed-tab background runner and scheduled daily brief — NOT RUN: latest callbacks require publishing; no deployment requested

## Rover Team HQ — Phase A
- [x] Add enforced action guardrails, owner-only approvals/notebooks, atomic budgets and global pause
- [x] Extend existing missions to account scope; preserve per-prospect workflows and approval-gated CRM writes
- [x] Build Team HQ roster/chat/approvals/activity/usage, Rules and Manage agents notebooks
- [x] Full suite 149 passed; authenticated 1280px/390px, saved pause/notebooks, real cited Lead replies, foreign notebook invisibility and denied direct writes verified
- [x] Account-wide plan/specialist/Verifier/artifact approval verified in Phase B; published closed-tab test still awaits deployment
- [x] Account-wide Scout record creation guarded in Phase B; server dedupe and 25 cap tested with real rows

## Pipeline redesign completion
- [x] Install supplied Board/List/Today layout, side panel and lost dialog without redesigning other pages
- [x] Reset follow-up progression server-side on status changes; add regression coverage
- [x] Run full tests (131 passed), inspect clean automatic type/build results and verify signed-in 1280px/390px layouts and saved next-step reload

## Dashboard repair and restyle
- [x] Fix layout, tooltip/heatmap rendering and modern dashboard-only styling
- [x] Unify contact-date rules and category aggregation; add regression tests
- [x] Verify signed-in charts, range selection and narrow layouts

## Multi-tenant workspaces
- [x] Add organizations, role memberships, spaces and atomic seven-day invitations with scoped access policies
- [x] Build Workspace Tasks, Docs, Members and Activity; join page and invite form
- [ ] Wire invitation emails — blocked until a sender domain is configured
- [x] Test authenticated organization/task/doc/activity flow, invitation acceptance and refresh, cross-org invisibility, guest read-only access and token privacy; remove test records

- [x] Reduce landing animation and scrolling work without changing its appearance
- [ ] Protected real-AI landing conversation is implemented; live verification blocked by AI Gateway 402 (insufficient workspace credits)

- [x] Onboarding: "Skip for now" button; marks profile onboarded so setup is one-time after signup
- [x] Rebrand: Rover logo (user-uploaded, unchanged) site-wide, white + navy theme, new favicon, name changed to Rover

- [x] AI lead finder chat (Apollo search, saved chats, reveal-on-click, lead credits, save/analyze prospects)
- [ ] Live lead results — blocked: connected Apollo account is on the Free plan (search API needs a paid plan)
- [x] Redesign public landing page around conversational lead finding, prospect evidence, outreach and editorial motion
- [x] Tier features: Starter (full reports, all channels, stars, PDF), Pro (advanced reports, unlimited outreach, pipeline, Excel/Sheets), Agency (client workspaces, task board, branded reports); admins get everything
- [ ] Paid checkout — deferred by user; tiers stay locked until payments are added

- [x] Prospect workspace: company/contact, score and explanation, evidence-aware research, editable outreach, follow-ups and activity timeline
- [x] Connected workflow: Discover matching context and single-lead fast-track, prospect bulk analysis/stage changes, client-filtered pipeline, dashboard action center and agency AI context
- [x] Usage clarity: separate analysis and lead-reveal balances; credits charged for successful operations only
- [ ] Live Apollo search remains dependent on an Apollo plan with search API access; public-web research fallback is available. LinkedIn scraping and Clay are not connected.
- [ ] Paid plan checkout remains deferred; locked tiers cannot be purchased in Rover yet.

- [x] Rover Team V1: Ask Rover, missions, plan/edit, 5 specialists + Verifier loop, approvals, evidence, usage, pause/resume/stop, history/search
- [ ] Rover Team: true background running when page is closed + in-app completion notice
- [ ] Rover Team: Autopilot permissions in Settings
- [ ] Connect Apollo.io in new workspace (connect card skipped by user)

## AI Employee — Phase 1
- [x] Business Brain (Knowledge page): sourced, scoped, revisioned facts; confirm/correct/forget; website suggestions
- [x] Agent Studio (Team page): rename, photo, role label, on/off, reset to default; Account Manager agent
- [x] Proposal / account brief / handoff outputs from confirmed facts only
- [x] Work Desk "Needs your decision" inbox across prospects (menu renamed only)
- [x] Approval version invalidation, task dependencies and claim expiry (columns added, logic pending)
- [ ] Close-the-tab background test on published site (blocked: needs publish + AI credits)

## App shell redesign
- [x] Apply requested app palette, Geist typography and flat surfaces
- [x] Replace sidebar, add workspace switcher and Verifier court navigation
- [x] Check authenticated desktop and mobile navigation and page overflow

## Verifier Court
- [x] Phase 1: one verification pipeline, court docket/case UI, approval and send gates, tests
- [x] Phase 2: rulebook, private proof, attach-proof and freshness gates
- [ ] Phase 3: sidebar count, draft/pipeline review gates, brief and Telegram integration
- [ ] Phase 3: policy assertions, full tests, automatic type/build checks and signed-in desktop/mobile checks
- [ ] Phase 3: fixture cleanup and architecture/verification notes

## Knowledge K1 (workspace phase paused)
- [x] Library: files (PDF/DOCX/TXT/MD/CSV), same-site website pages, pasted text, workspace doc snapshots; quotas and private storage
- [x] Suggestions with verified quotes, dedupe/conflict labels, confirm/edit/dismiss/bulk
- [x] Overview readiness, Facts (faq/objections/voice), Health (gaps, stale, conflicts), Ask with citations
- [x] Tests (pure + live isolation), full suite, desktop/mobile browser checks, fixture cleanup
- [x] K2: Knowledge used in analysis, drafts, @Rover, Team agents, brief and lead finder, with receipts and Verifier checks
- [x] K3: team knowledge — one-owner rows, role/space access, share copies, suggestions, workspace-only Rover knowledge, opt-in, Workspace Knowledge tab
- [x] K2 leftovers: receipts on daily brief and lead finder results
- [x] Polish: deterministic live tests (serial, per-run fixtures), direct team sources + member source suggestions, task-agent receipts, lead results table sizing

## Rover Agency A1a (foundation)
- [x] Schema: org/space owner columns, one-owner CHECK, child-scope guard, client read policies, house account, branding columns
- [x] rover-scope.server helper; personal-only filter on every existing personal query
- [x] Scoped server functions: prospects, notes, analysis, outreach, pipeline, deals/contacts; client knowledge/offers/proof context; chargeUsage seam
- [x] Move tool (to client, back to personal, old client workspaces) and explicit copy of offers/proof/knowledge
- [x] Account switcher + scoped Prospects list, prospect page, Pipeline
- [x] Tests (constraints, role matrix, isolation, knowledge context, move), full suite, browser fixture check
- [ ] A1b: scope lead finder, signals/desk, Verifier court, Team missions, CSV import/export, offers/proof editors

## Rover Agency A1b (every surface in client scope)
- [x] Verifier Court scoped (verifications, findings, mark sent, proof, org rulebook copy-on-first-use)
- [x] Rover Team missions scoped (missions/tasks/messages/artifacts; runner keeps scope); re-enable Watch/star/activity/Team on client prospects
- [x] Lint test: core-table access must use applyScope/scopedInsertValues or allowlist comment
- [x] Lead finder/jobs/chats scoped
- [x] Signals/Watch/Work Desk scoped (desk-runner keeps scope)
- [x] Routines/playbooks run in creation scope
- [x] CSV import/full export scoped
- [x] Offers/Proof editors scoped + copy-to-client button
- [x] Dashboard/Usage scoped (+A2 credits note)
- [x] Daily brief "Clients needing you" counts only
- [x] Query keys include scope; switching clears cache; account chip on every screen; friendly no-access page
- [x] Tests (isolation per surface, crons, import/export, org rulebook, lint, cache keys), full suite, browser 1280/390, cleanup

## Rover Agency A1c (Clients and Workspace connection)
- [x] Remove the two leftover K3 fixture orgs; extend K3 cleanup timeout and assert zero orgs remain
- [x] Clients grid, search/archive filter, metrics, staff avatars and client settings
- [x] Create client, private image logos, staff assignment, archive/restore and solo agency creation
- [x] Personal prospect and legacy workspace move pickers; copy Personal assets; agency branding
- [x] Client/agency/profile PDF branding fallback; retire the Agency task board
- [x] Client-space Rover tab and scoped read-only @Rover answers with receipts
- [x] Role/upload/move/branding/Rover/cleanup tests, clean typecheck/build, fixture browser checks and full suite

## A1c follow-up: live-suite reliability
- [x] Remove the two work-2a leftovers through the shared work-test cleanup and add run-scoped global fixture teardown
- [x] Run all four live-test groups without intervening edits; confirm clean typecheck/build and zero fixture orgs

## Agency A2 continuation
- [x] Diagnose Clients against the requesting owner's read-only membership; fix all ambiguous org embeds
- [x] Add app-created-org/solo regression coverage and verify preview
- [x] Commit A2 and regression changes (A2 maintenance checkpoint plus Clients fix)
- [x] Browser fixture flow at 1280/390: allowances, pool charge/block, health, CSV, manager privacy (AI outcome stubbed at real chargeUsage seam)
- [ ] Final unit suite and four live groups without intervening edits; cleanup and zero-fixture confirmation
