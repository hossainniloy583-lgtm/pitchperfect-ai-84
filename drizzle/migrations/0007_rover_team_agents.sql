CREATE TABLE public.agent_missions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  prospect_id uuid NOT NULL REFERENCES public.prospects(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'mission',
  title text NOT NULL DEFAULT 'New mission',
  goal text NOT NULL,
  status text NOT NULL DEFAULT 'planning',
  plan jsonb NOT NULL DEFAULT '{}'::jsonb,
  summary jsonb,
  verify_rounds integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_missions_prospect_idx ON public.agent_missions(prospect_id, created_at DESC);

CREATE TABLE public.agent_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES public.agent_missions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  agent text NOT NULL,
  instruction text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  position integer NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_tasks_mission_idx ON public.agent_tasks(mission_id, position);

CREATE TABLE public.agent_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES public.agent_missions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  agent text NOT NULL,
  content text NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_messages_mission_idx ON public.agent_messages(mission_id, created_at);

CREATE TABLE public.agent_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES public.agent_missions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  agent text NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending',
  verdict text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_artifacts_mission_idx ON public.agent_artifacts(mission_id);

CREATE TABLE public.agent_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES public.agent_missions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  agent text NOT NULL,
  claim text NOT NULL,
  classification text NOT NULL DEFAULT 'unknown',
  confidence text NOT NULL DEFAULT 'Medium',
  url text,
  snippet text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_sources_mission_idx ON public.agent_sources(mission_id);

CREATE TABLE public.agent_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES public.agent_missions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  agent text NOT NULL,
  kind text NOT NULL,
  quantity integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_usage_mission_idx ON public.agent_usage_events(mission_id);

GRANT SELECT ON public.agent_missions, public.agent_tasks, public.agent_messages, public.agent_artifacts, public.agent_sources, public.agent_usage_events TO authenticated;
GRANT ALL ON public.agent_missions, public.agent_tasks, public.agent_messages, public.agent_artifacts, public.agent_sources, public.agent_usage_events TO service_role;

ALTER TABLE public.agent_missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_usage_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read own missions" ON public.agent_missions FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "read own agent tasks" ON public.agent_tasks FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "read own agent messages" ON public.agent_messages FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "read own artifacts" ON public.agent_artifacts FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "read own sources" ON public.agent_sources FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "read own agent usage" ON public.agent_usage_events FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TRIGGER agent_missions_updated BEFORE UPDATE ON public.agent_missions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER agent_tasks_updated BEFORE UPDATE ON public.agent_tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER agent_artifacts_updated BEFORE UPDATE ON public.agent_artifacts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();