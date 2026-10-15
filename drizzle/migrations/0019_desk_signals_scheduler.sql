CREATE TABLE public.desk_settings (
  user_id uuid PRIMARY KEY,
  timezone text NOT NULL DEFAULT 'UTC',
  paused boolean NOT NULL DEFAULT false,
  daily_check_budget integer NOT NULL DEFAULT 20 CHECK (daily_check_budget BETWEEN 0 AND 200),
  monthly_check_budget integer NOT NULL DEFAULT 300 CHECK (monthly_check_budget BETWEEN 0 AND 5000),
  quiet_days integer NOT NULL DEFAULT 7 CHECK (quiet_days BETWEEN 1 AND 60),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.desk_settings TO authenticated;
GRANT ALL ON public.desk_settings TO service_role;
ALTER TABLE public.desk_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read desk settings" ON public.desk_settings FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.signal_monitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  prospect_id uuid NOT NULL REFERENCES public.prospects(id) ON DELETE CASCADE,
  kinds text[] NOT NULL DEFAULT ARRAY['site_change','hiring','announcement'],
  cadence_days integer NOT NULL DEFAULT 7 CHECK (cadence_days BETWEEN 1 AND 30),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled')),
  approved_at timestamptz NOT NULL DEFAULT now(),
  next_run_at timestamptz NOT NULL DEFAULT now(),
  last_run_at timestamptz,
  last_hash text,
  last_flags jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, prospect_id)
);
GRANT SELECT ON public.signal_monitors TO authenticated;
GRANT ALL ON public.signal_monitors TO service_role;
ALTER TABLE public.signal_monitors ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read monitors" ON public.signal_monitors FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE INDEX signal_monitors_due ON public.signal_monitors (status, next_run_at);
CREATE TRIGGER signal_monitors_updated BEFORE UPDATE ON public.signal_monitors FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.signal_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  monitor_id uuid NOT NULL REFERENCES public.signal_monitors(id) ON DELETE CASCADE,
  run_date date NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','succeeded','failed','skipped','cancelled')),
  source_url text,
  checked_at timestamptz,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (monitor_id, run_date)
);
GRANT SELECT ON public.signal_runs TO authenticated;
GRANT ALL ON public.signal_runs TO service_role;
ALTER TABLE public.signal_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read signal runs" ON public.signal_runs FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE INDEX signal_runs_user_date ON public.signal_runs (user_id, run_date);

CREATE TABLE public.signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  prospect_id uuid NOT NULL REFERENCES public.prospects(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('site_change','hiring','announcement')),
  summary text NOT NULL,
  excerpt text,
  source_url text NOT NULL,
  checked_at timestamptz NOT NULL,
  confidence text NOT NULL DEFAULT 'medium' CHECK (confidence IN ('low','medium','high')),
  dedupe_key text NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','seen','dismissed','false_positive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key)
);
GRANT SELECT ON public.signals TO authenticated;
GRANT ALL ON public.signals TO service_role;
ALTER TABLE public.signals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read signals" ON public.signals FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.desk_alerts (
  user_id uuid NOT NULL,
  alert_key text NOT NULL,
  kind text NOT NULL,
  prospect_id uuid,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_shown_at timestamptz NOT NULL DEFAULT now(),
  snoozed_until timestamptz,
  dismissed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, alert_key)
);
GRANT SELECT ON public.desk_alerts TO authenticated;
GRANT ALL ON public.desk_alerts TO service_role;
ALTER TABLE public.desk_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read desk alerts" ON public.desk_alerts FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.daily_briefs (
  user_id uuid NOT NULL,
  brief_date date NOT NULL,
  timezone text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, brief_date)
);
GRANT SELECT ON public.daily_briefs TO authenticated;
GRANT ALL ON public.daily_briefs TO service_role;
ALTER TABLE public.daily_briefs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read daily briefs" ON public.daily_briefs FOR SELECT TO authenticated USING (auth.uid() = user_id);