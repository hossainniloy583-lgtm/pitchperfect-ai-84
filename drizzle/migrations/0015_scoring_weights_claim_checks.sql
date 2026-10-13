ALTER TABLE public.client_workspaces ADD COLUMN IF NOT EXISTS score_weights jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS scoring_weights jsonb;
ALTER TABLE public.outreach_messages ADD COLUMN IF NOT EXISTS verification jsonb;
COMMENT ON COLUMN public.client_workspaces.score_weights IS 'Optional opportunity-score weights {fit,need,timing,reachability,evidence}; null = account default';
COMMENT ON COLUMN public.outreach_messages.verification IS 'Latest claim-check result {verdict, issues[], checked_at, rounds}';