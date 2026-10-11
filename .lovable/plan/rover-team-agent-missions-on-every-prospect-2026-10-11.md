# Rover Team — agent missions on every prospect

This follows your enhanced spec. The goal is for the user to finish their mission. The agents are how it gets done, not the product.

## What you'll get
A new **Rover Team** tab on each prospect: Overview | Research | Outreach | Activity | Rover Team.

**Two modes**
- **Ask Rover**: quick chat about the prospect ("What does this company do?"). No team run, so it's cheap.
- **Start Mission**: multi-step work, with mission templates (Find decision-maker, Qualify opportunity, Build outreach, Full prospect mission, Deep research, Follow-up mission) or your own goal.

**The team** (an extensible registry, so you can add more agents later)
- **Rover Lead** (blue) plans the mission, picks only the agents it needs, routes handoffs, summarizes, asks for approvals and asks you questions only when needed.
- **Contact Scout** (cyan) finds the decision-maker: Apollo first, then public web. It labels emails as verified direct, probable, generic or none, and says "Contact not verified" instead of guessing.
- **Research Analyst** (indigo) produces observed/inferred/unknown findings with sources and timestamps.
- **Opportunity Strategist** (violet) gives a score breakdown, recommended service, evidence, objections and a sales angle, matched to your Agency Profile.
- **Outreach Writer** (teal) writes cold emails, LinkedIn messages and connection notes, follow-ups and call openers. It responds to "@Writer make it shorter".
- **Verifier** (amber) audits the others' work and gives PASS / PASS WITH WARNINGS / REVISION REQUIRED / INSUFFICIENT EVIDENCE. It @mentions the responsible agent to fix issues, for at most 2 rounds. After that, Lead hands remaining issues to you.

**Live agent room**
- A group conversation where agents hand work to each other and challenge weak claims. Each agent shows a status: Thinking, Researching, Waiting, Needs approval, Verifying, Complete, Failed and so on.
- It shows short work summaries only, never hidden reasoning.
- You can message the whole team or @mention one agent. Lead updates the plan to include your request.

**Mission plan first**: for complex goals, Lead shows the goal, the agents it will use, the steps and any possible paid actions. You choose **Start Mission** or **Edit Plan**.

**Approval cards and outputs panel**
- Every result appears as a separate approval card in a right-side **Mission Outputs** panel. Outputs include contact, research report, opportunity analysis, outreach draft, follow-up and sources.
- Contact: Approve & Save, Reveal email (uses 1 contact credit), Reject.
- Report: Approve & Save, or Ask to revise.
- Draft: Approve, Edit, Regenerate, Mark as sent.
- Default is human approval. **Autopilot permissions** in Settings can allow specific actions: save verified research, create drafts, update stage, schedule follow-ups. Paid reveals, deletes and billing changes always ask first.

**Evidence**: clicking an insight shows its source, URL, snippet, time, agent, confidence and classification. Outreach claims link back to their evidence.

**Usage**: mission details show AI usage, research requests, contact credits and provider calls. Copy will say "Missions use Rover AI usage", not "no credits until approval".

**Mission history**: each mission gets its own page address, `/prospects/{id}/agents/{missionId}`. Refreshing restores messages, agent states, outputs, sources, approvals, usage and the plan. A searchable list shows title, date, status, goal, agents and outputs.

**Background running, pause, stop**: missions keep running when you leave the page. A "Rover Team is working…" indicator appears, plus an in-app notice when the mission is done. Pause keeps finished work and cancels queued steps, so you can change instructions, then Resume. Stop ends the mission.

**Clear failures**: for example, "Contact Scout couldn't verify a decision-maker", with options to try public web search, skip, add a known contact, continue without a contact, or retry. One agent failing doesn't end the mission.

**Layout**: mission history on the left, conversation in the centre, plan/agents/outputs/usage/sources on the right. On mobile the side panels become drawers. It keeps Rover's blue and white design, with agent colors used only on avatar rings, names, status dots and card accents.

## Build order
1. Database, agent registry, mission orchestrator and Ask Rover.
2. Live room UI with mission history, routing, the plan step and @mentions.
3. Specialist agents, the Verifier loop and evidence sources.
4. Approval cards, outputs panel and usage.
5. Background running, pause/resume/stop, notifications and failure options.
6. Autopilot permissions and mission search.

## Important blocker
Your workspace AI balance is currently empty: the AI service returns "not enough credits". I can build all of this, but missions can't run, and I can't test them live, until credits are added under Settings → Plans & credits.

## Technical details
- Tables (owner-only RLS, written by server code): `agent_missions`, `agent_runs`, `agent_messages`, `agent_tasks` (queued/running/waiting/blocked/needs_approval/completed/failed/cancelled), `agent_artifacts`, `agent_sources`, `agent_approvals`, `agent_actions` (idempotency key), `agent_usage_events`, plus `profiles.autopilot` jsonb.
- Agent registry module (`src/lib/agents/registry.ts`) with an id, role, color, tools and prompt for each agent, so new agents are added as config.
- Orchestrator: a server route starts a mission run, and work advances step by step through a self-continuing tick. Each step is one streamed Responses call (`openai/gpt-6-astra`) with strict JSON output that writes messages, tasks, artifacts and sources to the database. The browser follows progress through Realtime on `agent_messages` and `agent_tasks`, so leaving the page doesn't stop the work. Pause and stop flags are checked before each step.
- Tools reuse existing code: lead search/reveal (`leads.server.ts`), site scraping (`scrape.server.ts`) and analysis/outreach prompts. Approvals call existing save/reveal/analysis paths, so entitlement and credit checks stay in one place.
- Shared mission context is built once per mission from the prospect, analyses, leads, agency profile/services, outreach and activities.
- New rate limits: `agent_mission`, `agent_chat`. Plan gating: Ask Rover is available on every plan, Missions on Starter and above (adjustable).
