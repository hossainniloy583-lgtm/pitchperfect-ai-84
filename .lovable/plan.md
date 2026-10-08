# Rover Agent Team on the Prospect page

## What you'll get
A new **Agents** tab on every prospect page. You give Rover a goal (for example "Find the owner and write a LinkedIn intro"), and a team of agents works on it while you watch each step live.

- **Lead finder** – looks for the decision-maker at this company (Apollo first, then public web sources). Never invents people or emails.
- **Researcher** – reviews the website and evidence, scores the opportunity, labels facts as observed / inferred / unknown.
- **Outreach writer** – drafts messages for the channels you pick, using your agency profile.
- **Verifier** – checks every result for made-up or unsupported claims. If it finds problems, it sends the work back to the right agent to fix (up to 2 rounds), then gives a pass/flag verdict.

## Group conversation, like Grok
- The mission runs as a live group chat. Each agent has its own name, avatar and color, and talks in the thread: the Lead finder hands findings to the Researcher, the Researcher briefs the Outreach writer, and the Verifier challenges claims ("Where is the evidence for this?"). The others reply and fix their work.
- A **Rover lead** agent coordinates: it decides who speaks next and sums up when the team is done.
- You can join at any time. Type a message to the whole team, or @mention one agent ("@Writer make it shorter"). The lead routes it, and the agents continue with your input.
- You can also simply chat with Rover about the prospect without starting a full mission.

## How control works
- Agents only propose. Nothing is saved and no credits are used until you press **Approve** on a result card (save report, save draft, reveal contact).
- Each step shows as a collapsible card: which agent, what it did, what the Verifier said.
- A **Stop** button cancels a running mission.

## Saved threads
- Each mission is its own thread, listed in the Agents tab, with its own page address so it reopens after refresh.
- Start a new mission anytime; past ones stay in history for that prospect.

## Limits and plans
- Uses the existing rate limits and plan rules (e.g. full reports stay Starter+, reveals use lead credits only when approved).
- One mission counts as one agent run; approving a report uses one analysis credit, same as today.

## Important blocker
Your workspace AI balance is currently empty (the AI service returns "not enough credits"). I can build everything, but agents cannot actually run, and I cannot test them live, until credits are added in Settings → Plans & credits.

## Technical details
- New tables: `agent_threads` (prospect_id, title, status) and `agent_steps` (thread_id, agent, kind, content jsonb, verdict, pending_action jsonb, approved_at). Owner-only RLS; writes via server functions.
- Route `/prospects/$id/agents/$threadId`; Agents tab lists threads and links to it.
- Server route streams a supervisor loop (gpt-6-astra via Responses, streamed) with tools: find_contact, research, write_outreach, verify. Each tool reuses existing logic in leads.server.ts / analysis code. Steps persisted as they finish.
- Approve actions call existing save/reveal/analysis functions, so credit and entitlement checks stay in one place.
- New rate limit `agent_run`.
