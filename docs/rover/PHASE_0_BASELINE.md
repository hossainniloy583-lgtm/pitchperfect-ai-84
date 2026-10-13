# Phase 0 — Baseline inventory, audit and preservation contract

Read-only audit. No app behavior changed.

## 1. Stack (proven from code)

| Layer | Actual |
|---|---|
| Framework | TanStack Start 1.168 / React 19 / Vite 7, deployed as Cloudflare Worker (`src/server.ts`, `src/start.ts`) |
| Backend | Lovable Cloud (managed Postgres + auth + storage), one instance for preview and published |
| Auth | Email/password + Google via Lovable broker (`src/integrations/lovable`), session in localStorage, `_authenticated/route.tsx` gate (ssr:false), bearer attached by `attachSupabaseAuth` in `src/start.ts` |
| AI | Lovable AI Gateway, `LOVABLE_API_KEY` server-only (`ai.server.ts`, `leads.server.ts`, `agents/agents.server.ts`, `api/public/demo.ts`) |
| Lead data | Apollo (`APOLLO_API_KEY` — NOT set in secrets) then AI web_search fallback (`leads.server.ts`) |
| Billing | None live. `subscriptions.plan` defaults Free; no Stripe/Paddle code or secrets |
| Jobs | DB trigger `agent_missions_wake` → `wake_agent_runner()` (pg_net) → `/api/public/agents-runner` (bearer token in `agent_runner_config`). No queue, no cron schedules |
| Rate limits | `consume_rate_limit()` SQL fn via `rate-limit.server.ts` |
| Tests | vitest 3 (`bun run test`), `tsgo --noEmit`, eslint+prettier |

## 2. Inventory

### Routes
Public: `/`, `/pricing`, `/contact`, `/privacy`, `/terms`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/callback`.
Server routes (no site auth): `/api/public/demo` (IP+global rate limit, no data tools), `/api/public/agents-runner` (timing-safe bearer).
Authenticated: `/dashboard` (Work Desk), `/leads`, `/prospects`, `/prospects/new`, `/prospects/$id`, `/prospects/$id/agents/$missionId`, `/pipeline`, `/outreach`, `/agency`, `/knowledge`, `/team`, `/onboarding`, `/settings`, `/usage`.

### Server functions (createServerFn)
| Module | Responsibility |
|---|---|
| `prospects.functions.ts` | prospect CRUD, star, list, report gating |
| `analysis.functions.ts` → `analysis.server.ts`, `scrape.server.ts`, `ai.server.ts` | website fetch (public-URL + redirect checks), AI analysis, credit only on success |
| `leads.functions.ts` → `leads.server.ts` | chat→filters, Apollo search/reveal, web fallback, import to prospect |
| `workflow.functions.ts` | activity log, follow-ups |
| `profile.functions.ts`, `agency.functions.ts` | profile/AI context, services, workspaces, tasks |
| `agents.functions.ts` → `agents/agents.server.ts`, `claim.ts`, `registry.ts`, `identity.ts` | missions, chat, tick, artifacts, pending decisions, completion notices |
| `brain.functions.ts` → `brain.server.ts` | Business Brain facts, agent identity overrides |
| `contact.functions.ts` | contact form (publishable client + validated insert policy) |
| Entitlements | `plans.ts` (client), `entitlements.server.ts` (server, admin→Agency), `usage.server.ts` (limits) |

### Database (public)
analyses, prospects, prospect_notes, prospect_activities, outreach_messages, leads, lead_chats, lead_chat_messages, profiles, user_services, subscriptions, usage_periods, user_roles, client_workspaces, agency_tasks, business_facts, agent_missions, agent_tasks, agent_messages, agent_artifacts, agent_sources, agent_usage_events, agent_identity_overrides, agent_runner_config (no policies, service-only), rate_limits (service-only), contact_messages (insert-only). Bucket: `agent-avatars` (private, owner-folder policies). All app tables owner-scoped by `user_id`; agent/brain/lead/billing tables are SELECT-only for the browser, writes via service role after server ownership checks.

### Agents
Registry IDs: lead, scout, researcher, strategist, writer, verifier, manager. Lead + verifier cannot be disabled. Verifier max 2 revision rounds. Outputs require approval (no Autopilot).

## 3. Call chains

- **Search**: `/leads` chat → `leads.functions` (rate limit) → `leads.server` AI filter extraction → Apollo (fails: no key) → `webSearchLeads` (Responses API + `web_search`, reasoning low) → rows written via service role → reveal → `webRevealLead` / Apollo match → reveal credit.
- **Entitlement**: UI `hasFeature(plan)` ← `entitlements.server` (subscriptions.plan, admin→Agency). Credit limits ← `usage.server.ensureUsage` (subscriptions.plan only).
- **Research/score**: `analysis.functions` → scrape → AI JSON (observed/inferred/unknown) → `analyses` + prospect score/priority.
- **Draft**: prospect page Outreach tab → `prospects.functions`/`ai.server` → `outreach_messages`; mark sent → activity + stage.
- **Pipeline**: `prospects.status` stages; Pro+ gate.

## 4. Recorded anomalies vs code

| # | Anomaly | Finding | Status |
|---|---|---|---|
| A1 | Agency badge but 10-analysis limit | `usage.server.ts:13` reads `subscriptions.plan` only; `entitlements.server.ts:7` upgrades admins to Agency. Admin sees Agency features with Free credit limits. | ROOT CAUSE PROVEN (code) |
| A2 | ~80 s discovery spinner | Apollo call fails first (no key), then web_search Responses call with reasoning and no timeout/streaming progress (`leads.server.ts:138-260`). | LIKELY, timing NOT MEASURED |
| A3 | Contact readiness | No single "contact readiness" field; logic spread across prospect page/next-action. Need the video frame to locate the exact UI. | NOT PROVEN |
| A4 | LinkedIn tab shows email recipient | No recipient field gated by channel found by search in `prospects.$id.tsx`; needs screenshot to locate. | NOT PROVEN |
| A5 | "I prepared a concept" claim | Phrase not in prompts; generated by model. No post-generation check blocks unsupported deliverable claims in outreach (only Verifier in Rover Team). | CAUSE PLAUSIBLE, NOT PROVEN |

The reference video for these anomalies is not available in this project; supply it to confirm A2–A5.

## 5. Security check

| Area | Result |
|---|---|
| Client env leakage | PASS — only `VITE_SUPABASE_*` publishable values in browser; all secrets read inside server handlers |
| Unprotected mutations | PASS by reading — mutations behind `requireSupabaseAuth` + ownership + rate limits; NOT RUN as automated test |
| RLS / cross-workspace | Owner-scoped by user_id; workspace scoping for brain facts in `retrieveBrain`. Cross-account test NOT RUN |
| CORS | No custom CORS headers; same-origin only. PASS |
| External fetches | `scrape.server.ts` public-URL + redirect checks; Apollo/AI fixed hosts |
| Error boundaries | Root `errorComponent` only; no per-route boundaries (risk R6) |
| Telemetry | `lovable-error-reporting.ts`, `error-capture.ts`; no provider-usage dashboard |

## 6. Risk register (ranked)

| ID | Sev | Risk | Evidence | Candidate files |
|---|---|---|---|---|
| R1 | High | Credit limits disagree with plan shown (A1) | usage.server.ts:13 | `usage.server.ts`, `entitlements.server.ts` |
| R2 | High | Slow discovery with no timeout (A2) | leads.server.ts | `leads.server.ts`, `leads.functions.ts`, `leads.tsx` |
| R3 | High | Unsupported claims in outreach drafts (A5) | no claim check outside agents | `ai.server.ts`, `prospects.functions.ts` |
| R4 | Med | AI Gateway out of credits (402) blocks AI features | earlier runs | — (workspace billing) |
| R5 | Med | Background runner untested in production | not published/tested | `api/public/agents-runner.ts` |
| R6 | Med | Single root error boundary | `__root.tsx` | authenticated routes |
| R7 | Low | Lint baseline fails (formatting) | 2,339 prettier errors | repo-wide; fix only with explicit approval |
| R8 | Low | Plan limits duplicated in `usage.server.ts` vs `plans.ts` | two constants | both |
| R9 | Info | Apollo not connected; billing not live | secrets list | — |

## 7. Dependency map (critical)

```text
routes/_authenticated/* ─► lib/*.functions.ts ─► lib/*.server.ts ─► Lovable Cloud / AI Gateway / Apollo
                         └► plans.ts (client gates)   entitlements.server.ts ◄─ usage.server.ts
prospects.$id.tsx ─► prospects/analysis/workflow/agents functions, rover-team.tsx
agents.functions ─► agents.server ─► registry, claim, identity, brain.server, usage.server
DB trigger agent_missions_wake ─► wake_agent_runner ─► /api/public/agents-runner ─► agents.server
```

## 8. Test baseline (2026-10-13)

| Command | Result |
|---|---|
| `bunx tsgo --noEmit` | PASS |
| `bunx vitest run` | PASS (6/6) |
| `bunx eslint .` | FAIL — 2,347 errors (2,339 prettier, 5 no-explicit-any, 2 no-control-regex, 1 prefer-const), pre-existing |
| Build (harness) | PASS per build log |
| E2E journeys, security scan, RLS cross-account, prod headers | NOT RUN |

## 9. Backup / rollback strategy

- Code: each phase is a separate change set; revert via Lovable history to the pre-phase version.
- Schema: additive-only migrations (new nullable/defaulted columns, new tables); never drop/rename. Rollback = stop using new objects in code, mark deprecated; data preserved.
- Data: no data rewrites without a dated backup table copy in the same migration.
- Sensitive features ship off by default behind flags.

## 10. Proposed Phase 1 (awaiting approval)

1. R1: compute credit limits from the same effective tier as entitlements (one shared limit table in `plans.ts`).
2. R2: add timeout + skip Apollo when no key + progress state on discovery; measure before/after.
3. R3/A5: add a claim guard on generated outreach (no unverifiable deliverable claims).
4. A3/A4: fix after the reference video/screenshots confirm the exact screens.
