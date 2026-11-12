CREATE TABLE public.client_guardrails(
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid PRIMARY KEY REFERENCES public.spaces(id) ON DELETE CASCADE,
 autonomy jsonb NOT NULL DEFAULT '{}'::jsonb,
 daily_send_cap integer CHECK(daily_send_cap BETWEEN 0 AND 10000),
 daily_credit_budget integer CHECK(daily_credit_budget BETWEEN 0 AND 100000),
 kill_switch boolean NOT NULL DEFAULT false,
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT client_guardrails_json_chk CHECK(jsonb_typeof(autonomy)='object')
);
REVOKE ALL ON public.client_guardrails FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.client_guardrails TO authenticated; GRANT ALL ON public.client_guardrails TO service_role;
ALTER TABLE public.client_guardrails ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_guardrails_read ON public.client_guardrails FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id));
CREATE TABLE public.client_guardrail_audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL,
 changed_fields text[] NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.client_guardrail_audit FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.client_guardrail_audit TO authenticated; GRANT ALL ON public.client_guardrail_audit TO service_role;
ALTER TABLE public.client_guardrail_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_guardrail_audit_read ON public.client_guardrail_audit FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id));
ALTER TABLE public.agent_traces ADD COLUMN space_id uuid;
CREATE INDEX agent_traces_client_day_idx ON public.agent_traces(org_id,space_id,created_at);
CREATE FUNCTION public.client_guardrail_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); o uuid; s uuid; old public.client_guardrails; levels text[]:=ARRAY['auto','auto_notify','ask','never']; actions text[]:=ARRAY['research','web_search','site_check','draft_create','note_write','stage_suggest','stage_change','task_create','contact_reveal','send_message','delete_data','spend_credits','external_post','record_create'];
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _action<>'save' THEN RAISE EXCEPTION 'Unknown guardrail action'; END IF;
 o:=(_data->>'orgId')::uuid; s:=(_data->>'spaceId')::uuid;
 IF public.rover_scope_role(o,s) IS NULL OR public.workspace_role(o) NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager or admin required'; END IF;
 IF NOT coalesce((public.consume_rate_limit(u::text,'guardrail_write',30,60)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Guardrail rate limit exceeded'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(COALESCE(_data->'autonomy','{}'::jsonb)) k WHERE k NOT IN (SELECT unnest(actions))) OR EXISTS(SELECT 1 FROM jsonb_each_text(COALESCE(_data->'autonomy','{}'::jsonb)) v WHERE v.value NOT IN (SELECT unnest(levels))) THEN RAISE EXCEPTION 'Invalid client action ladder'; END IF;
 SELECT * INTO old FROM public.client_guardrails WHERE org_id=o AND space_id=s;
 INSERT INTO public.client_guardrails(org_id,space_id,autonomy,daily_send_cap,daily_credit_budget,kill_switch,updated_by)
 VALUES(o,s,COALESCE(_data->'autonomy','{}'::jsonb),(_data->>'dailySendCap')::integer,(_data->>'dailyCreditBudget')::integer,COALESCE((_data->>'killSwitch')::boolean,false),u)
 ON CONFLICT(space_id) DO UPDATE SET autonomy=excluded.autonomy,daily_send_cap=excluded.daily_send_cap,daily_credit_budget=excluded.daily_credit_budget,kill_switch=excluded.kill_switch,updated_by=u,updated_at=now();
 INSERT INTO public.client_guardrail_audit(org_id,space_id,actor_id,changed_fields) VALUES(o,s,u,ARRAY(SELECT key FROM jsonb_object_keys(jsonb_build_object('autonomy',COALESCE(_data->'autonomy','{}'::jsonb),'dailySendCap',(_data->>'dailySendCap')::integer,'dailyCreditBudget',(_data->>'dailyCreditBudget')::integer,'killSwitch',COALESCE((_data->>'killSwitch')::boolean,false))) key WHERE jsonb_build_object('autonomy',COALESCE(_data->'autonomy','{}'::jsonb),'dailySendCap',(_data->>'dailySendCap')::integer,'dailyCreditBudget',(_data->>'dailyCreditBudget')::integer,'killSwitch',COALESCE((_data->>'killSwitch')::boolean,false))->key IS DISTINCT FROM (CASE WHEN old.space_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('autonomy',old.autonomy,'dailySendCap',old.daily_send_cap,'dailyCreditBudget',old.daily_credit_budget,'killSwitch',old.kill_switch) END)->key));
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Client agent guardrails changed');
 RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.client_guardrail_command(text,jsonb) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.client_guardrail_command(text,jsonb) TO authenticated,service_role;