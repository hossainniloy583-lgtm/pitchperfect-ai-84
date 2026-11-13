CREATE OR REPLACE FUNCTION public.prospect_domain_key(_value text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT nullif(lower(regexp_replace(coalesce(_value,''),'^https?://(www\.)?|/.*$','','g')),'') $$;
CREATE OR REPLACE FUNCTION public.prospect_name_city_key(_name text,_city text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT lower(regexp_replace(coalesce(_name,''),'[^a-zA-Z0-9]+','','g'))||'|'||lower(regexp_replace(coalesce(_city,''),'[^a-zA-Z0-9]+','','g')) $$;
CREATE INDEX prospects_scope_domain_idx ON public.prospects(org_id,space_id,public.prospect_domain_key(website));
CREATE INDEX prospects_personal_domain_idx ON public.prospects(user_id,public.prospect_domain_key(website)) WHERE org_id IS NULL;
CREATE INDEX prospects_scope_name_city_idx ON public.prospects(org_id,space_id,public.prospect_name_city_key(business_name,city));

CREATE OR REPLACE FUNCTION public.prospect_duplicate_candidates(_org uuid,_space uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE _out jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
 IF _org IS NULL AND _space IS NULL THEN
   WITH scoped AS (SELECT * FROM public.prospects WHERE user_id=auth.uid() AND org_id IS NULL), keys AS (SELECT id,business_name,public.prospect_domain_key(website) k FROM scoped WHERE public.prospect_domain_key(website) IS NOT NULL UNION SELECT id,business_name,public.prospect_name_city_key(business_name,city) FROM scoped), grouped AS (SELECT k,jsonb_agg(jsonb_build_object('id',id,'name',business_name) ORDER BY id) prospects FROM keys GROUP BY k HAVING count(DISTINCT id)>1) SELECT coalesce(jsonb_agg(jsonb_build_object('key',k,'prospects',prospects)),'[]'::jsonb) INTO _out FROM grouped;
 ELSIF _org IS NOT NULL AND _space IS NOT NULL AND public.rover_scope_readable(_org,_space) THEN
   WITH scoped AS (SELECT * FROM public.prospects WHERE org_id=_org AND space_id=_space), keys AS (SELECT id,business_name,public.prospect_domain_key(website) k FROM scoped WHERE public.prospect_domain_key(website) IS NOT NULL UNION SELECT id,business_name,public.prospect_name_city_key(business_name,city) FROM scoped), grouped AS (SELECT k,jsonb_agg(jsonb_build_object('id',id,'name',business_name) ORDER BY id) prospects FROM keys GROUP BY k HAVING count(DISTINCT id)>1) SELECT coalesce(jsonb_agg(jsonb_build_object('key',k,'prospects',prospects)),'[]'::jsonb) INTO _out FROM grouped;
 ELSE RAISE EXCEPTION 'You do not have access to that account' USING ERRCODE='42501'; END IF;
 RETURN _out;
END $$;
REVOKE ALL ON FUNCTION public.prospect_duplicate_candidates(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.prospect_duplicate_candidates(uuid,uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.prospect_merge(_keep uuid,_drop uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE k public.prospects; d public.prospects; r record; chosen uuid; moved integer:=0;
BEGIN
 IF auth.uid() IS NULL OR _keep=_drop THEN RAISE EXCEPTION 'Invalid merge' USING ERRCODE='42501'; END IF;
 SELECT * INTO k FROM public.prospects WHERE id=_keep FOR UPDATE; SELECT * INTO d FROM public.prospects WHERE id=_drop FOR UPDATE;
 IF k.id IS NULL OR d.id IS NULL OR k.user_id IS DISTINCT FROM d.user_id OR k.org_id IS DISTINCT FROM d.org_id OR k.space_id IS DISTINCT FROM d.space_id THEN RAISE EXCEPTION 'Prospects must be in the same account' USING ERRCODE='42501'; END IF;
 IF k.org_id IS NULL THEN IF k.user_id<>auth.uid() THEN RAISE EXCEPTION 'Not your prospect' USING ERRCODE='42501'; END IF;
 ELSIF public.rover_scope_role(k.org_id,k.space_id) NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Only managers can merge client prospects' USING ERRCODE='42501'; END IF;
 UPDATE public.prospects SET industry=coalesce(nullif(k.industry,''),d.industry),website=coalesce(nullif(k.website,''),d.website),city=coalesce(nullif(k.city,''),d.city),country=coalesce(nullif(k.country,''),d.country),notes=coalesce(nullif(k.notes,''),d.notes),next_action=coalesce(nullif(k.next_action,''),d.next_action),next_action_due=coalesce(k.next_action_due,d.next_action_due),tags=(SELECT array_agg(DISTINCT tag) FROM unnest(k.tags||d.tags) tag),custom_fields=d.custom_fields||k.custom_fields,updated_at=now() WHERE id=k.id;
 UPDATE public.prospect_notes SET prospect_id=k.id WHERE prospect_id=d.id; GET DIAGNOSTICS moved=ROW_COUNT;
 UPDATE public.prospect_activities SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.analyses SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.contacts SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.leads SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.agent_missions SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.agent_events SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.agency_tasks SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.routine_runs SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.tasks SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.signals SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.desk_alerts SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.verifications SET prospect_id=k.id WHERE prospect_id=d.id;
 UPDATE public.signal_monitors SET prospect_id=k.id WHERE prospect_id=d.id AND NOT EXISTS (SELECT 1 FROM public.signal_monitors sm WHERE sm.prospect_id=k.id AND sm.kind=signal_monitors.kind);
 DELETE FROM public.signal_monitors WHERE prospect_id=d.id;
 IF EXISTS(SELECT 1 FROM public.deals WHERE prospect_id=k.id) AND EXISTS(SELECT 1 FROM public.deals WHERE prospect_id=d.id) THEN
   UPDATE public.deals kd SET value=coalesce(kd.value,dd.value),currency=coalesce(kd.currency,dd.currency),expected_close=coalesce(kd.expected_close,dd.expected_close),outcome_reason=coalesce(kd.outcome_reason,dd.outcome_reason) FROM public.deals dd WHERE kd.prospect_id=k.id AND dd.prospect_id=d.id;
   DELETE FROM public.deals WHERE prospect_id=d.id;
 ELSE UPDATE public.deals SET prospect_id=k.id WHERE prospect_id=d.id; END IF;
 FOR r IN SELECT channel FROM public.outreach_messages WHERE prospect_id IN(k.id,d.id) GROUP BY channel LOOP
   SELECT id INTO chosen FROM public.outreach_messages WHERE prospect_id IN(k.id,d.id) AND channel=r.channel ORDER BY updated_at DESC,created_at DESC,id DESC LIMIT 1;
   DELETE FROM public.outreach_messages WHERE prospect_id IN(k.id,d.id) AND channel=r.channel AND id<>chosen;
   UPDATE public.outreach_messages SET prospect_id=k.id WHERE id=chosen;
 END LOOP;
 DELETE FROM public.prospects WHERE id=d.id;
 IF k.org_id IS NOT NULL THEN INSERT INTO public.org_audit_events(org_id,actor_id,action,target_type,target_id,metadata) VALUES(k.org_id,auth.uid(),'prospects.merged','prospect',k.id,jsonb_build_object('keep_id',k.id,'drop_id',d.id)); END IF;
 RETURN jsonb_build_object('keep_id',k.id,'merged',true);
END $$;
REVOKE ALL ON FUNCTION public.prospect_merge(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.prospect_merge(uuid,uuid) TO authenticated,service_role;
