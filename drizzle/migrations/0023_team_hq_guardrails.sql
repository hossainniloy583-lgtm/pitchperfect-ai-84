ALTER TABLE public.agent_missions ALTER COLUMN prospect_id DROP NOT NULL;
ALTER TABLE public.agent_traces ADD COLUMN action_type text;
ALTER TABLE public.desk_settings ADD COLUMN agents_paused boolean NOT NULL DEFAULT false;
ALTER TABLE public.desk_settings ADD COLUMN autonomy jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.desk_settings ADD COLUMN daily_ai_cap integer;
ALTER TABLE public.desk_settings ADD COLUMN monthly_ai_cap integer;
CREATE TABLE public.agent_notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, agent_id text NOT NULL, body text NOT NULL CHECK(char_length(body) <= 500), source text NOT NULL DEFAULT 'user' CHECK(source IN ('user','agent','learned')), pinned boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.agent_notes TO authenticated;
GRANT ALL ON public.agent_notes TO service_role;
ALTER TABLE public.agent_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY notes_owner_read ON public.agent_notes FOR SELECT TO authenticated USING(auth.uid() = user_id);
CREATE INDEX agent_notes_owner ON public.agent_notes(user_id,agent_id,created_at);
CREATE TABLE public.agent_action_approvals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, mission_id uuid NOT NULL REFERENCES public.agent_missions(id) ON DELETE CASCADE, task_id uuid REFERENCES public.agent_tasks(id) ON DELETE CASCADE, action_type text NOT NULL, version integer NOT NULL DEFAULT 1, body text NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','consumed')), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(task_id,action_type,version));
GRANT SELECT ON public.agent_action_approvals TO authenticated;
GRANT ALL ON public.agent_action_approvals TO service_role;
ALTER TABLE public.agent_action_approvals ENABLE ROW LEVEL SECURITY;
CREATE POLICY approvals_owner_read ON public.agent_action_approvals FOR SELECT TO authenticated USING(auth.uid() = user_id);
CREATE TABLE public.agent_step_reservations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, mission_id uuid NOT NULL REFERENCES public.agent_missions(id), agent text NOT NULL, day date NOT NULL, month text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.agent_step_reservations TO authenticated;
GRANT ALL ON public.agent_step_reservations TO service_role;
ALTER TABLE public.agent_step_reservations ENABLE ROW LEVEL SECURITY;
CREATE POLICY steps_owner_read ON public.agent_step_reservations FOR SELECT TO authenticated USING(auth.uid() = user_id);
CREATE INDEX agent_steps_budget ON public.agent_step_reservations(user_id,day,month);
CREATE OR REPLACE FUNCTION public.reserve_agent_step(_user uuid,_mission uuid,_agent text,_day date,_daily integer,_monthly integer) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE nday integer; nmonth integer; cfg public.desk_settings%ROWTYPE;
BEGIN
PERFORM pg_advisory_xact_lock(hashtextextended(_user::text, 78));
IF NOT EXISTS(SELECT 1 FROM public.agent_missions WHERE id=_mission AND user_id=_user) THEN RETURN 'blocked'; END IF;
SELECT * INTO cfg FROM public.desk_settings WHERE user_id=_user;
IF cfg.agents_paused THEN RETURN 'paused'; END IF;
SELECT count(*) FILTER(WHERE day=_day),count(*) INTO nday,nmonth FROM public.agent_step_reservations WHERE user_id=_user AND month=to_char(_day,'YYYY-MM');
IF nday >= _daily OR nmonth >= _monthly THEN RETURN 'over_budget'; END IF;
INSERT INTO public.agent_step_reservations(user_id,mission_id,agent,day,month) VALUES(_user,_mission,_agent,_day,to_char(_day,'YYYY-MM'));
RETURN 'allowed'; END $$;
REVOKE ALL ON FUNCTION public.reserve_agent_step(uuid,uuid,text,date,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_agent_step(uuid,uuid,text,date,integer,integer) TO service_role;
CREATE OR REPLACE FUNCTION public.guard_agent_notes() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE total integer; victim uuid;
BEGIN
PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || NEW.agent_id, 79));
IF TG_OP='INSERT' THEN
SELECT count(*) INTO total FROM public.agent_notes WHERE user_id=NEW.user_id AND agent_id=NEW.agent_id;
IF total >= 50 THEN
SELECT id INTO victim FROM public.agent_notes WHERE user_id=NEW.user_id AND agent_id=NEW.agent_id AND NOT pinned ORDER BY created_at,id LIMIT 1;
IF victim IS NULL THEN RAISE EXCEPTION 'Notebook full: unpin or delete a note first'; END IF;
DELETE FROM public.agent_notes WHERE id=victim AND user_id=NEW.user_id;
END IF;
END IF;
NEW.updated_at=now(); RETURN NEW;
END $$;
CREATE TRIGGER agent_notes_cap BEFORE INSERT OR UPDATE ON public.agent_notes FOR EACH ROW EXECUTE FUNCTION public.guard_agent_notes();