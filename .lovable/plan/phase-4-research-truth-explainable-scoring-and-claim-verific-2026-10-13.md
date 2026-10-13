# Phase 4 — Research truth, explainable scoring and claim verification

## A. What exists today (read from code)
- Analysis: `analysis.functions.ts` → `buildAnalysisPrompt` (`analysis.server.ts`) → `callAi` + `validateReport` (`ai.server.ts`). Website text comes from `scrape.server.ts` and is already fenced as untrusted.
- Evidence: each observation is `{type: observed|inferred|unknown, text, confidence, evidence}`. `evidence` is free text only: no URL, publisher, excerpt or capture date.
- Score: `opportunity_score` / `confidence_score` are one number each, chosen by the model. No component breakdown, no weights, and the same evidence can get a different score (not reproducible).
- Outreach: `OUTREACH_SYSTEM` asks the writer to stay truthful, but nothing checks drafts in code. A draft can say "I made a mockup" or "we audited your site" with no proof.
- Verifier (Rover Team, `agents.server.ts`): AI-only verdict PASS / PASS WITH WARNINGS / REVISION REQUIRED / INSUFFICIENT EVIDENCE. It allows at most 2 revision rounds (already built). It does not record which facts failed, and it does not block "mark sent".
- UI: the Observed/Inferred/Unknown cards and evidence links in `prospects.$id.tsx` stay as they are.

## B. Root causes
1. Evidence is unstructured, so claims can't be traced to a source, a date or a freshness.
2. The model decides the score, so it can't be explained or reproduced.
3. No check in code catches claims about things the sender did ("I made…", "we work with…").

## C. Changes (additive, small)
New pure modules (no I/O, fully testable):
- `src/lib/evidence.ts`: normalize to `{url, publisher, excerpt, fetched_at, confidence, category, provenance, status}`. Status values: supported fact / evidence-based inference / no data. A URL only counts if it was actually fetched (the snapshot URL, or one of its redirects). Anything else becomes "no data". A negative claim (for example "no booking system") with no observed excerpt is downgraded to inference.
- `src/lib/scoring.ts`: rubric with Fit 30, Need 25, Timing 15, Reachability 15, Evidence 15. The model only rates each part 0–5 and points to evidence IDs; code does the math. Weights are cleaned up (no negatives, total must be above 0, scaled to 100). A part with no evidence is shown as "missing". Its weight is shared out to the other parts instead of counting as 0, so metrics that can't be checked don't drag a prospect down. Same input always gives the same score. High/Medium/Low bands don't change.
- `src/lib/claim-check.ts`: rule-based draft checker. Pass / flag / fail, with the failing sentence and the reason. It covers: claims about the sender's own work (mockup, concept, audit, "worked with [client]", results) with no matching saved deliverable or proof; social numbers that weren't fetched; job titles not found in sources; facts with no evidence ID. Fixes are offered as honest conditional wording ("I could put together a quick concept if useful").

Wiring:
- `ai.server.ts`: extend the schema hint so the model returns component ratings, evidence IDs and excerpts. `validateReport` still accepts old reports.
- `analysis.functions.ts`: after validating, normalize evidence, work out the score in code and store it in `analysis_json` (`evidence_items`, `score_breakdown`, `rubric_version`). `prospects.opportunity_score` is filled from the computed score. The credit rule doesn't change.
- Outreach generation: run `claim-check` on every draft. If it fails, send it back to the writer once with the trace (at most 2 tries in total). The final verdict and trace are saved with the draft.
- `workflow` mark-sent: blocked when the latest check is `fail` with critical issues. The user sees the flagged sentences and can edit the draft.
- Rover Team Verifier: run `claim-check` in code before the AI verdict. A critical failure makes the verdict REVISION REQUIRED and records which claims failed in `meta`. The existing 2-round limit stays.
- UI, inside the existing prospect page (no redesign): small reason cards under the score (part, rating, weight, evidence or "missing"), an excerpt and capture date on each evidence card, and a verifier badge and flagged lines on outreach drafts.

Schema: migration `0015_scoring_weights` adds `client_workspaces.score_weights jsonb` (nullable, so null means default weights) and a `scoring_weights` jsonb on `profiles` for the company default. Owner RLS stays as it is. The "verified-fact store" reuses the existing `business_facts` (confirmed facts) together with the analysis `evidence_items`. No new fact table.

Rollback: old reports still display. The new fields are optional, the columns are nullable and can be ignored, and the mark-sent block sits behind the flag `CLAIM_GATE` (on by default, can be turned off in one constant).

## D/E. Risks and checks
- Re-scoring existing prospects is not automatic. Old scores stay until the next analysis, to avoid surprise changes.
- A rule-based checker can wrongly flag honest text. Flags can be overridden by editing; only "fail" blocks sending.
- Live analysis spends AI credits (it returned 402 before). Live checks will run only if credits are available.

Tests (vitest), using fixtures:
- adversarial website instructions ignored
- 404 source becomes no data
- fake job title is flagged
- client proof missing fails
- unverified social numbers are flagged
- same input gives the same score
- weights are cleaned up correctly
- a missing part isn't counted against the prospect
- "I made a visual concept" fails, and passes once a deliverable is attached
- conditional rewrite passes
- mark-sent is blocked on fail

Plus typecheck, a browser check of the reason cards, and a manifest update.

Does not need: secrets, spending money, or sending messages.
