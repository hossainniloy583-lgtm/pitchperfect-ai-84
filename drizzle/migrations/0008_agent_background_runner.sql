CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
ALTER TABLE public.agent_missions ADD COLUMN IF NOT EXISTS completion_unseen boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS agent_missions_status_idx ON public.agent_missions(status, updated_at);

CREATE TABLE IF NOT EXISTS public.agent_runner_config (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  token text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex')
);
REVOKE ALL ON public.agent_runner_config FROM anon, authenticated;
GRANT ALL ON public.agent_runner_config TO service_role;
ALTER TABLE public.agent_runner_config ENABLE ROW LEVEL SECURITY;
INSERT INTO public.agent_runner_config (id) VALUES (1) ON CONFLICT DO NOTHING;