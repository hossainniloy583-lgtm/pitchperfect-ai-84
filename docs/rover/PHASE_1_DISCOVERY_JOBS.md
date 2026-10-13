# Phase 1 — Discovery performance and reliable jobs

## Trace (before)
`leads.tsx send()` → one `sendLeadMessage` request → planSearch (LLM, no deadline) → Apollo (fails instantly: no key) → webSearchLeads (LLM + web_search, no deadline) → save leads → reply. The UI showed one spinner for the full request; a refresh lost it.

## Measured (sandbox → AI Gateway, single runs, not p95)
| Step | Time |
|---|---|
| Planning (reasoning low) | 2.9 s simple prompt; 4.5 s real prompt |
| Web search, 12 results | 16.5 s simple; 40.4 s / 36.4 s (low reasoning) / 51.8 s real prompt |
| Web search, 50 results | 37.5 s simple prompt |
Root cause of the slow spinner: **LLM web-search latency in series with planning, with no deadline or progress** (not provider timeout, network or frontend polling). Apollo adds ~0 s because it fails before any network call.

## Job model
`queued → running → (partial | completed)`, or `failed` (retryable: up to 3 attempts, backoff 0.5–30 s with full jitter) or `cancelled`.
- Idempotency: unique `(user_id, idempotency_key)`; one active job per chat.
- Claim: optimistic update on status + claim expiry (90 s); expired claims are resumable.
- Deadlines: plan 20 s, Apollo 8 s, web 50 s, total budget 75 s.
- Partial: complete lead objects are parsed from the stream and saved as they arrive; a timed-out run with results is `partial`.
- Billing: search charges no credits; retries cannot charge. Reveal credits unchanged.

## After (live browser run, "Dental clinics in Leeds, UK — owners")
Feedback at 1.6 s, stage labels at ~10 s, elapsed timer and Stop visible throughout, final result at 62 s with 3 companies marked partial. Duplicate submit created 1 job and 1 user message.

## SLO targets (targets, not measurements)
Initial feedback < 2 s — met (1.6 s). First usable results p95 < 15 s — NOT met for web search (provider-bound, 36–52 s); expected to be achievable with Apollo. End-to-end capped at ~75 s.

## Test matrix
| Case | Method | Result |
|---|---|---|
| State machine, backoff, retryable codes | vitest | PASS |
| Truncated / malformed / empty model output | vitest | PASS |
| Real search with progress + partial | Playwright | PASS |
| Duplicate click | Playwright + DB | PASS |
| User cancel | Playwright + DB | PASS |
| Provider latency deadline | live run hit 50 s cap → partial | PASS |
| Zero results | code path ("No matching leads") | NOT RUN live |
| Refresh / resume | code path (expired claim) | NOT RUN live |
| Expired session | UI message on poll error | NOT RUN |
| Two tenants | RLS policy inspection | PASS by inspection, NOT RUN live |
