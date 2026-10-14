CREATE TABLE public.agent_traces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  mission_id uuid NOT NULL REFERENCES public.agent_missions(id) ON DELETE CASCADE,
  task_id uuid,
  agent text NOT NULL,
  tool text NOT NULL,
  decision text NOT NULL DEFAULT 'allowed' CHECK (decision IN ('allowed','blocked')),
  rule text,
  attempt integer NOT NULL DEFAULT 1,
  started_at timestamptz NOT NULL DEFAULT now(),
  duration_ms integer,
  tokens_in integer,
  tokens_out integer,
  result text NOT NULL CHECK (result IN ('ok','failed','timeout','blocked','retry')),
  error_code text,
  source_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_traces_mission_idx ON public.agent_traces (mission_id, started_at);
GRANT SELECT ON public.agent_traces TO authenticated;
GRANT ALL ON public.agent_traces TO service_role;
ALTER TABLE public.agent_traces ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own traces" ON public.agent_traces FOR SELECT TO authenticated USING (auth.uid() = user_id);
ALTER TABLE public.agent_tasks ADD COLUMN attempts integer NOT NULL DEFAULT 0;
ALTER TABLE public.agent_tasks ADD COLUMN last_error_code text;