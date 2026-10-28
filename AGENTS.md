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

- Lead search plans stream server-side; only service-role writes may persist provider contacts and reveal usage, preventing forged contact data or credits.
- The public landing demo streams bounded AI conversations through a same-origin public server route with fail-closed IP/global limits; it has no live-search or account-data tools, so examples cannot be mistaken for verified leads.

- Plan features live in src/lib/plans.ts (client-safe) and are enforced server-side via src/lib/entitlements.server.ts; admins (user_roles) resolve to Agency — so locks can't be bypassed from the browser and admins can test everything.
- Lead finder source chain: Apollo first, then AI web research (gpt-6-astra + web_search tool) over public data; web leads use synthetic `web:<domain>` ids in apollo_person_id and `source` column on leads; web reveal uses webRevealLead, never fabricated contacts.
- Site scrolling uses Lenis with its bundled CSS and autoRaf; reveal targets are hidden only after hydration and observer registration, so server-rendered content remains visible and reduced-motion users are unaffected.
- Prospect workspace uses owner-scoped research, outreach, activities and next-action rules to keep the workflow connected.
- Agency AI context lives in profiles.ai_context and user_services metadata (migration 0004). Do not expose unrevealed contact emails. Discover single-lead fast-track analyzes before opening the workspace; pipeline supports client workspace filtering.
- Rover Team uses a registry and claimed tasks with service-role writes; managed runners and the open mission page advance work without forged output.
- Rover background work uses managed cron-authenticated routes with database leases and bounded batches; legacy wake_agent_runner is a no-op to prevent recursive/stale published workers.
- Business Brain (business_facts, migration 0010): facts carry source, status, revision and scope (company or one client workspace); corrections insert a new revision and supersede the old row; agents get only confirmed facts via brain.server retrieveBrain, scoped so one client's facts never reach another's prospects.
- Lead discovery runs as durable `lead_search_jobs` (src/lib/lead-jobs.ts rules, lead-search.server.ts runner): idempotent start, claim-based run/resume, provider deadlines and streamed partial saves, so a search never hangs and retries never duplicate.
- Credits: quotas live only in PLAN_QUOTAS (src/lib/plans.ts); effective tier comes from entitlements.server (subscription, explicit expiring override, admin test access); every billable action goes through usage.server chargeOnce → usage_ledger reserve/settle, so charges happen once, only on success, and history is immutable.
- Agency offers live in public.offers (versioned rows, lineage_id + is_current; workspace_id null = company). Rover recommends only confirmed in-scope offers via offers.server loadOffersForProspect — so client catalogues never leak and templates never count until confirmed.
- Agent identities: defaults in registry.ts, overrides in agent_identity_overrides via identity.ts (override > default > initials); UI must use resolveAgent; disabled agents are filtered server-side in planMission.
- Pipeline CRM (src/lib/crm.ts pure rules, crm.functions.ts): contacts/deals/import_runs are written only by server fns with the service role after an ownership check; CSV import matches by Rover id → domain → name+city and never overwrites with blanks, so re-imports are idempotent.
- Pipeline uses owner-scoped listPipeline joins and pure pipeline rules; updateProspect resets follow-up progression only on genuine stage changes and never accepts client progression, keeping stage moves independent of reminder completion.
- Work Desk (src/lib/desk.ts pure rules, desk.server.ts, desk.functions.ts, migration 0019): queue items must carry source/time/value; signal checks only run for user-approved monitors, once per monitor per local day, within per-account budgets, from a daily managed schedule — so alerts never repeat inside the quiet period and nothing is charged or sent.

- AppShell uses `.app-theme`; dashboard styles are container-scoped and aggregation helpers tested. Pipeline filters confer no permissions; Shared Workspace has separate org/space RLS, leaving legacy records private.
- Org roles never reuse platform roles; authenticated RPCs guard membership and one-client guest access. Join tokens are hashed, email-bound, seven-day and atomically redeemed; URL fragments prevent referrer leakage.
- Team HQ missions have nullable prospect scope; routines read only their selected workspace. Scout record_create uses shared prospect persistence, atomic identity dedupe and mission caps.
- Agent guardrails are enforced before planner/chat/summary/tool/output actions; atomic step reservations enforce plan-capped budgets, settings fail closed, and global pause gates both mission ticks and signal monitors.
- Agent action approval binds the exact staged output body; pending_output is server-owned and reused after approval without another model rewrite, preserving the reviewed version.
- Notebooks and routines/events/runs are owner-read, service-write. Atomic run claims enforce dedupe/cooldown; failure counters trip routines; ID-only outbox triggers preserve origin/depth.
- Phase C playbooks/version history, scrubbed learning and custom-agent base-policy intersection revalidate at save/run; Lead and Verifier cannot be cloned.
- Phase D channels reuse server-only actions shared with authenticated web wrappers; Telegram identity comes only from a verified private-chat link, never a caller user ID or fabricated bearer token.
- Channel secrets stay server-only; hash-only link redemption and signed opaque callbacks are atomically single-use. Column grants exclude chat IDs; channel internal tables are service-only. Notifications use an ID-only deduped outbox and leased bounded delivery, preserving mute, quiet hours and pause.
- Subdirectories may have their own AGENTS.md (e.g. src/lib/verify); read it before changing files there.
- Verifier Court is the single review room for everything leaving Rover: service-written hash-bound verdicts, rule-first checks, lazy cached AI passes, owner-read/service-write tables (verifier_ai_cache is service-only), and court-gated Telegram approvals; see src/lib/verify/AGENTS.md before changing anything there.
