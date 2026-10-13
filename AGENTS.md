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

- Lead finder: AI (openai/gpt-6-astra via Responses, streamed server-side) turns chat into Apollo search filters in src/lib/leads.server.ts; lead rows and reveal credits are written only via service role so users cannot fake contact data or credits.
- The public landing demo streams bounded AI conversations through a same-origin public server route with fail-closed IP/global limits; it has no live-search or account-data tools, so examples cannot be mistaken for verified leads.

- Plan features live in src/lib/plans.ts (client-safe) and are enforced server-side via src/lib/entitlements.server.ts; admins (user_roles) resolve to Agency — so locks can't be bypassed from the browser and admins can test everything.
- Lead finder source chain: Apollo first, then AI web research (gpt-6-astra + web_search tool) over public data; web leads use synthetic `web:<domain>` ids in apollo_person_id and `source` column on leads; web reveal uses webRevealLead, never fabricated contacts.
- Site scrolling uses Lenis with its bundled CSS and autoRaf; reveal targets are hidden only after hydration and observer registration, so server-rendered content remains visible and reduced-motion users are unaffected.
- Prospect workspace unifies research, outreach and activity; src/lib/workflow.functions.ts logs owner-scoped activities (migration 0003) and dashboard follow-ups. src/lib/next-action.ts provides next actions.
- Agency AI context lives in profiles.ai_context and user_services metadata (migration 0004). Do not expose unrevealed contact emails. Discover single-lead fast-track analyzes before opening the workspace; pipeline supports client workspace filtering.
- Rover Team (src/lib/agents/*, agents.functions.ts, migration 0007): a registry defines agents; the orchestrator runs one claimed task per tick, driven by the open mission page, and writes with the service role, so the browser cannot forge agent output and new agents are added as config.
- Rover Team background runs: a DB trigger wakes /api/public/agents-runner (private token in agent_runner_config) when a mission enters running, and the runner re-wakes itself only while work remains — no idle polling, and it never starts missions itself.
