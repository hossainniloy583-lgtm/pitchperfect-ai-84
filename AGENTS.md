<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Lead search plans stream server-side; only service-role writes persist provider contacts and reveal usage, preventing forged contacts or credits.
- The landing demo streams bounded AI chats via a same-origin public route with fail-closed IP/global limits; no live-search or account-data tools, so examples can't be mistaken for verified leads.
- Plan features live in src/lib/plans.ts (client-safe), enforced server-side via entitlements.server.ts; admins (user_roles) resolve to Agency — locks can't be bypassed from the browser and admins can test everything.
- Lead finder chain: Apollo first, then AI web research over public data; web leads use synthetic `web:<domain>` ids and a `source` column; web reveal uses webRevealLead, never fabricated contacts.
- Scrolling uses Lenis with bundled CSS and autoRaf; reveal targets hide only after hydration and observer registration, so SSR content stays visible and reduced-motion users are unaffected.
- Prospect workspace uses owner-scoped research, outreach, activities and next-action rules to keep the workflow connected.
- Agency AI context lives in profiles.ai_context and user_services metadata. Never expose unrevealed contact emails. Discover fast-track analyzes before opening the workspace; pipeline supports client workspace filtering.
- Rover Team uses a registry and claimed tasks with service-role writes; managed cron-authenticated runners with database leases and bounded batches advance work without forged output; legacy wake_agent_runner is a no-op.
- Business Brain (business_facts): facts carry source, status, revision and scope (company or one client workspace); corrections insert a new revision and supersede the old; agents get only confirmed facts via brain.server retrieveBrain, so one client's facts never reach another's prospects.
- Lead discovery runs as durable lead_search_jobs: idempotent start, claim-based run/resume, provider deadlines and streamed partial saves — searches never hang, retries never duplicate.
- Credits: quotas live only in PLAN_QUOTAS; effective tier from entitlements.server (subscription, expiring override, admin test access); every billable action goes through usage.server chargeOnce → usage_ledger reserve/settle — charged once, only on success, immutable history.
- Offers live in public.offers (versioned, lineage_id + is_current; workspace_id null = company). Rover recommends only confirmed in-scope offers via offers.server loadOffersForProspect — client catalogues never leak, templates never count until confirmed.
- Agent identities: defaults in registry.ts, overrides in agent_identity_overrides (override > default > initials); UI must use resolveAgent; disabled agents are filtered server-side in planMission.
- Pipeline CRM (crm.ts pure rules, crm.functions.ts): contacts/deals/import_runs are service-role writes after ownership checks; CSV import matches Rover id → domain → name+city, never overwrites with blanks (idempotent re-imports). updateProspect resets follow-up progression only on genuine stage changes and never accepts client progression.
- Work Desk (desk.ts, desk.server.ts): queue items carry source/time/value; signal checks run only for user-approved monitors, once per monitor per local day, within budgets, from a daily managed schedule — no repeated alerts inside quiet periods, nothing charged or sent.
- AppShell uses `.app-theme`; dashboard styles are container-scoped. Pipeline filters confer no permissions; Shared Workspace has separate org/space RLS, leaving legacy records private.
- Workspace chat uses existing authenticated chat functions only; one private body-free user notice subscription invalidates authorized queries, while legacy collaboration remains in Space.
- Workspace work/chat tables: REVOKE ALL from PUBLIC/anon/authenticated, then grant authenticated SELECT and service_role ALL (upload tickets service-only), because default privileges bypass the server-write boundary. Task reads use work-reads.ts loadTaskPage, counting subtasks by a separate parent_id query (the self-embed is ambiguous to PostgREST).
- Space Docs extend space_docs in place: client SELECT via doc_access only, all writes through the doc_command RPC whose triggers enforce the editor-JSON allowlist (mirrored in src/lib/docs.ts), so direct API calls cannot store unsafe nodes, links or foreign images; see docs/rover/WORKSPACE_DOCS_3A.md.
- Org roles never reuse platform roles; authenticated RPCs guard membership and one-client guest access. Join tokens are hashed, email-bound, seven-day, atomically redeemed; URL fragments prevent referrer leakage.
- Team HQ missions have nullable prospect scope; routines read only their selected workspace. Scout record_create uses shared prospect persistence, atomic identity dedupe and mission caps.
- Agent guardrails run before planner/chat/summary/tool/output actions; atomic step reservations enforce plan-capped budgets; settings fail closed; global pause gates mission ticks and signal monitors.
- Agent action approval binds the exact staged output body; pending_output is server-owned and reused after approval without another model rewrite.
- Notebooks and routines/events/runs are owner-read, service-write. Atomic run claims enforce dedupe/cooldown; failure counters trip routines; ID-only outbox triggers preserve origin/depth.
- Playbooks/version history, scrubbed learning and custom-agent base-policy intersection revalidate at save/run; Lead and Verifier cannot be cloned.
- Channels reuse server-only actions shared with authenticated web wrappers; Telegram identity comes only from a verified private-chat link. Channel secrets stay server-only; hash-only link redemption and signed opaque callbacks are atomically single-use; column grants exclude chat IDs; notifications use an ID-only deduped outbox with leased bounded delivery, preserving mute, quiet hours and pause.
- Subdirectories may have their own AGENTS.md (e.g. src/lib/verify); read it before changing files there.
- Verifier Court reviews everything leaving Rover: service-written hash-bound verdicts, rule-first checks, lazy cached AI passes, owner-read/service-write tables, court-gated Telegram approvals; see src/lib/verify/AGENTS.md.
- Inbox/profiles/search (0052, docs/rover/WORKSPACE_INBOX_3B.md): body-free notifications only via inbox_notify, re-checked by RLS on display; profiles in workspace_profiles via profile_command; people data via people.server loadPeople; search via search-core on the caller RLS client; one shared per-user realtime subscription (reused channel names reject new callbacks).
- Workspace Rover (0053, docs/rover/WORKSPACE_ROVER_4A.md): every chat/task agent step maps to an existing Teams Action via workspace-ladder.ts + enforceAction, reading with the summoner's RLS client — no second permission system.
- Database privileges (0054): anon holds nothing in public except contact_messages INSERT, nobody but service_role holds TRUNCATE/REFERENCES/TRIGGER, every authenticated table privilege must be backed by a permissive policy, and trigger functions are service-only; legacy-privileges.test.ts checks the live catalog, so new tables and functions must grant explicitly.
- Workspace connect (0056/0057, docs/rover/WORKSPACE_CONNECT_4B.md): cards only via SECURITY DEFINER share_post (capped, deduped); link previews via link-safety.ts + link-preview.server.ts.
- Knowledge (0058–0061, docs/rover/KNOWLEDGE_K1.md, KNOWLEDGE_K3.md): one owner per row (user XOR org); writes are service-side after caller-RLS role checks; AI context only via getKnowledgeContext (personal: company + one client + opted-in single org; workspace: org + one space); outputs keep citation ids only. Team sources go through org-sources.server (org quota RPC; member suggestions stay `proposed` and unprocessed until owner/admin review).
- Tests touching the real database are listed in vitest.config.ts LIVE_TESTS and run in one fork, one file at a time, because they share the signed-in test user; each live test creates fixtures inside try and removes them in finally, with per-run ids/dates.
- Agency A1a (0062, docs/rover/AGENCY_A1A.md): core rows are personal (org/space null) or one client space; CHECK + child-scope trigger, client SELECT via rover_scope_readable only, writes via rover-scope.server resolveScope then service role; personal queries must add org_id IS NULL so client rows never leak into personal views.
