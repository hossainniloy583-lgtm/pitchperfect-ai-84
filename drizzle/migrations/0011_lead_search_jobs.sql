CREATE TABLE public.lead_search_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  workspace_id uuid REFERENCES public.client_workspaces(id) ON DELETE SET NULL,
  chat_id uuid NOT NULL REFERENCES public.lead_chats(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','partial','completed','failed','cancelled')),
  stage text NOT NULL DEFAULT 'queued',
  found integer NOT NULL DEFAULT 0,
  source text,
  error_code text,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  claim_expires_at timestamptz,
  timings jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX lead_search_jobs_chat_idx ON public.lead_search_jobs (chat_id, created_at DESC);
GRANT SELECT ON public.lead_search_jobs TO authenticated;
GRANT ALL ON public.lead_search_jobs TO service_role;
ALTER TABLE public.lead_search_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own lead search jobs" ON public.lead_search_jobs FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE TRIGGER lead_search_jobs_updated BEFORE UPDATE ON public.lead_search_jobs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();