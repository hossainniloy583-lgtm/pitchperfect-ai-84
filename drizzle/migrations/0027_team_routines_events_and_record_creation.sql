CREATE TABLE public.agent_routines (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 80), agent_id text NOT NULL CHECK(agent_id IN ('lead','scout','researcher','strategist','writer','manager','verifier')), instruction text NOT NULL CHECK(char_length(instruction) BETWEEN 1 AND 1000), trigger_kind text NOT NULL CHECK(trigger_kind IN ('schedule','event')), schedule jsonb NOT NULL DEFAULT '{}', event_kind text CHECK(event_kind IN ('prospect_analyzed','stage_changed','follow_up_due','reply_logged','signal_detected','deal_going_cold','deal_lost','mission_blocked')), scope jsonb NOT NULL DEFAULT '{}', max_runs_per_day integer NOT NULL DEFAULT 5 CHECK(max_runs_per_day BETWEEN 1 AND 20), status text NOT NULL DEFAULT 'paused' CHECK(status IN ('active','paused','tripped')), consecutive_failures integer NOT NULL DEFAULT 0, last_run_at timestamptz, next_run_at timestamptz, last_result text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.agent_routines TO authenticated;
GRANT ALL ON public.agent_routines TO service_role;
ALTER TABLE public.agent_routines ENABLE ROW LEVEL SECURITY;
CREATE POLICY routines_owner_read ON public.agent_routines FOR SELECT TO authenticated USING(auth.uid()=user_id);
CREATE TABLE public.routine_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, routine_id uuid NOT NULL REFERENCES public.agent_routines(id) ON DELETE CASCADE, trigger_key text NOT NULL, prospect_id uuid REFERENCES public.prospects(id) ON DELETE SET NULL, mission_id uuid REFERENCES public.agent_missions(id) ON DELETE SET NULL, status text NOT NULL DEFAULT 'queued', started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, error_code text, chain_depth integer NOT NULL DEFAULT 0 CHECK(chain_depth BETWEEN 0 AND 2), UNIQUE(routine_id,trigger_key)
);
GRANT SELECT ON public.routine_runs TO authenticated;
GRANT ALL ON public.routine_runs TO service_role;
ALTER TABLE public.routine_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY routine_runs_owner_read ON public.routine_runs FOR SELECT TO authenticated USING(auth.uid()=user_id);
CREATE INDEX routine_runs_daily ON public.routine_runs(routine_id,started_at);
CREATE TABLE public.agent_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('prospect_analyzed','stage_changed','follow_up_due','reply_logged','signal_detected','deal_going_cold','deal_lost','mission_blocked')), prospect_id uuid REFERENCES public.prospects(id) ON DELETE CASCADE, payload jsonb NOT NULL DEFAULT '{}', origin text NOT NULL DEFAULT 'user', chain_depth integer NOT NULL DEFAULT 0 CHECK(chain_depth BETWEEN 0 AND 2), dedupe_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz, expires_at timestamptz NOT NULL DEFAULT (now()+interval '7 days'), UNIQUE(user_id,dedupe_key)
);
GRANT SELECT ON public.agent_events TO authenticated;
GRANT ALL ON public.agent_events TO service_role;
ALTER TABLE public.agent_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY events_owner_read ON public.agent_events FOR SELECT TO authenticated USING(auth.uid()=user_id);
CREATE INDEX agent_events_pending ON public.agent_events(created_at) WHERE processed_at IS NULL;
CREATE TABLE public.agent_worker_leases (key text PRIMARY KEY, token uuid NOT NULL, expires_at timestamptz NOT NULL);
GRANT ALL ON public.agent_worker_leases TO service_role;
ALTER TABLE public.agent_worker_leases ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.acquire_agent_lease(_key text,_token uuid,_seconds integer) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 INSERT INTO public.agent_worker_leases(key,token,expires_at) VALUES(_key,_token,now()+make_interval(secs=>LEAST(_seconds,300))) ON CONFLICT(key) DO UPDATE SET token=EXCLUDED.token,expires_at=EXCLUDED.expires_at WHERE agent_worker_leases.expires_at<=now();
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.acquire_agent_lease(text,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_agent_lease(text,uuid,integer) TO service_role;
ALTER TABLE public.agent_missions ADD COLUMN routine_id uuid REFERENCES public.agent_routines(id) ON DELETE SET NULL;
ALTER TABLE public.agent_missions ADD COLUMN chain_depth integer NOT NULL DEFAULT 0;
ALTER TABLE public.agent_missions ADD COLUMN brief_date date;
ALTER TABLE public.agent_tasks ADD COLUMN next_retry_at timestamptz;
ALTER TABLE public.desk_settings ADD COLUMN brief_time text NOT NULL DEFAULT '08:30';
ALTER TABLE public.desk_settings ADD COLUMN ai_block_code text;
ALTER TABLE public.desk_settings ADD COLUMN ai_block_reason text;
ALTER TABLE public.prospects ADD COLUMN source text;
ALTER TABLE public.prospects ADD COLUMN source_mission_id uuid REFERENCES public.agent_missions(id) ON DELETE SET NULL;
ALTER TABLE public.prospects ADD COLUMN team_company_key text;
CREATE UNIQUE INDEX team_prospect_identity ON public.prospects(user_id,team_company_key) WHERE team_company_key IS NOT NULL;
CREATE OR REPLACE FUNCTION public.validate_agent_event() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE k text; v jsonb;
BEGIN
 IF NEW.origin NOT IN ('user','agent') AND NEW.origin !~ '^routine:[a-f0-9-]{36}$' THEN RAISE EXCEPTION 'Invalid event origin'; END IF;
 IF jsonb_typeof(NEW.payload)<>'object' THEN RAISE EXCEPTION 'IDs only'; END IF;
 FOR k,v IN SELECT * FROM jsonb_each(NEW.payload) LOOP
 IF k NOT IN ('analysis_id','activity_id','signal_id','mission_id','prospect_id','deal_id') OR jsonb_typeof(v)<>'string' OR trim(both '"' from v::text) !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' THEN RAISE EXCEPTION 'Events contain IDs only'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER agent_events_ids_only BEFORE INSERT OR UPDATE ON public.agent_events FOR EACH ROW EXECUTE FUNCTION public.validate_agent_event();
CREATE OR REPLACE FUNCTION public.emit_rover_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE ek text; pid uuid; obj jsonb; orgn text:='user'; depth integer:=0; dk text;
BEGIN
 IF TG_TABLE_NAME='analyses' THEN ek:='prospect_analyzed';pid:=NEW.prospect_id;obj:=jsonb_build_object('analysis_id',NEW.id);dk:='analysis:'||NEW.id;
 ELSIF TG_TABLE_NAME='signals' THEN ek:='signal_detected';pid:=NEW.prospect_id;obj:=jsonb_build_object('signal_id',NEW.id);orgn:='agent';dk:='signal:'||NEW.id;
 ELSIF TG_TABLE_NAME='prospect_activities' THEN
 IF NEW.kind NOT IN ('reply','replied') THEN RETURN NEW; END IF; ek:='reply_logged';pid:=NEW.prospect_id;obj:=jsonb_build_object('activity_id',NEW.id);dk:='reply:'||NEW.id;
 ELSIF TG_TABLE_NAME='prospects' THEN
 IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.outcome IS NOT DISTINCT FROM OLD.outcome THEN RETURN NEW; END IF;
 ek:=CASE WHEN NEW.status='Lost' OR NEW.outcome='lost' THEN 'deal_lost' ELSE 'stage_changed' END;pid:=NEW.id;obj:=jsonb_build_object('prospect_id',NEW.id);dk:=ek||':'||NEW.id||':'||NEW.updated_at||':'||NEW.status;
 ELSIF TG_TABLE_NAME='agent_missions' THEN
 IF NEW.status NOT IN ('needs_input','failed') OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;ek:='mission_blocked';pid:=NEW.prospect_id;obj:=jsonb_build_object('mission_id',NEW.id);orgn:=CASE WHEN NEW.routine_id IS NULL THEN 'agent' ELSE 'routine:'||NEW.routine_id END;depth:=NEW.chain_depth;dk:='blocked:'||NEW.id||':'||NEW.updated_at;
 END IF;
 INSERT INTO public.agent_events(user_id,kind,prospect_id,payload,origin,chain_depth,dedupe_key) VALUES(NEW.user_id,ek,pid,obj,orgn,depth,dk) ON CONFLICT(user_id,dedupe_key) DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER rover_analysis_event AFTER INSERT ON public.analyses FOR EACH ROW EXECUTE FUNCTION public.emit_rover_event();
CREATE TRIGGER rover_signal_event AFTER INSERT ON public.signals FOR EACH ROW EXECUTE FUNCTION public.emit_rover_event();
CREATE TRIGGER rover_reply_event AFTER INSERT ON public.prospect_activities FOR EACH ROW EXECUTE FUNCTION public.emit_rover_event();
CREATE TRIGGER rover_stage_event AFTER UPDATE ON public.prospects FOR EACH ROW EXECUTE FUNCTION public.emit_rover_event();
CREATE TRIGGER rover_blocked_event AFTER UPDATE ON public.agent_missions FOR EACH ROW EXECUTE FUNCTION public.emit_rover_event();
CREATE OR REPLACE FUNCTION public.claim_routine_run(_routine uuid,_key text,_prospect uuid,_depth integer,_day date,_tz text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.agent_routines%ROWTYPE; result uuid; n integer;
BEGIN
 SELECT * INTO r FROM public.agent_routines WHERE id=_routine FOR UPDATE;
 IF r.id IS NULL OR r.status<>'active' OR EXISTS(SELECT 1 FROM public.desk_settings WHERE user_id=r.user_id AND (agents_paused OR ai_block_code IS NOT NULL)) THEN RETURN NULL; END IF;
 IF _prospect IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.prospects WHERE id=_prospect AND user_id=r.user_id) THEN RETURN NULL; END IF;
 SELECT count(*) INTO n FROM public.routine_runs WHERE routine_id=r.id AND (started_at AT TIME ZONE _tz)::date=_day;
 IF n>=r.max_runs_per_day THEN RETURN NULL; END IF;
 IF _prospect IS NOT NULL AND EXISTS(SELECT 1 FROM public.routine_runs WHERE routine_id=r.id AND prospect_id=_prospect AND started_at>now()-interval '24 hours') THEN RETURN NULL; END IF;
 INSERT INTO public.routine_runs(user_id,routine_id,trigger_key,prospect_id,chain_depth) VALUES(r.user_id,r.id,_key,_prospect,_depth) ON CONFLICT(routine_id,trigger_key) DO NOTHING RETURNING id INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.claim_routine_run(uuid,text,uuid,integer,date,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_routine_run(uuid,text,uuid,integer,date,text) TO service_role;
CREATE OR REPLACE FUNCTION public.limit_active_routines() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE cap integer:=0; tier text; n integer;
BEGIN
 IF NEW.status='active' THEN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,83));
 IF EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=NEW.user_id AND role='admin') THEN cap:=30;
 ELSE
 SELECT plan INTO tier FROM public.subscriptions WHERE user_id=NEW.user_id LIMIT 1;
 cap:=CASE tier WHEN 'Agency' THEN 30 WHEN 'Pro' THEN 10 WHEN 'Starter' THEN 2 ELSE 0 END;
 SELECT GREATEST(cap,COALESCE(max(CASE tier WHEN 'Agency' THEN 30 WHEN 'Pro' THEN 10 WHEN 'Starter' THEN 2 ELSE 0 END),0)) INTO cap FROM public.entitlement_overrides WHERE user_id=NEW.user_id AND expires_at>now();
 END IF;
 SELECT count(*) INTO n FROM public.agent_routines WHERE user_id=NEW.user_id AND status='active' AND id<>NEW.id;
 IF n>=cap THEN RAISE EXCEPTION 'Active routine plan limit reached'; END IF;
 END IF;
 NEW.updated_at:=now();RETURN NEW;
END $$;
CREATE TRIGGER agent_routine_plan_limit BEFORE INSERT OR UPDATE ON public.agent_routines FOR EACH ROW EXECUTE FUNCTION public.limit_active_routines();
CREATE OR REPLACE FUNCTION public.guard_team_prospect_cap() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE n integer;
BEGIN
 IF NEW.source_mission_id IS NOT NULL THEN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.source_mission_id::text,84));
 IF NOT EXISTS(SELECT 1 FROM public.agent_missions WHERE id=NEW.source_mission_id AND user_id=NEW.user_id AND prospect_id IS NULL) THEN RAISE EXCEPTION 'Account mission ownership required'; END IF;
 SELECT count(*) INTO n FROM public.prospects WHERE source_mission_id=NEW.source_mission_id;
 IF n>=25 THEN RAISE EXCEPTION 'Mission record limit reached'; END IF;
 NEW.source:='rover_team';
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER team_prospect_cap BEFORE INSERT ON public.prospects FOR EACH ROW EXECUTE FUNCTION public.guard_team_prospect_cap();