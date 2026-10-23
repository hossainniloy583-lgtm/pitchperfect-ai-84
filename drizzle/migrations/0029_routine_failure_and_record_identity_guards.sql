CREATE OR REPLACE FUNCTION public.finish_routine_failure(_routine uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
UPDATE public.agent_routines SET consecutive_failures=consecutive_failures+1,status=CASE WHEN consecutive_failures+1>=3 THEN 'tripped' ELSE status END,last_result='failed',updated_at=now() WHERE id=_routine;
END $$;
REVOKE ALL ON FUNCTION public.finish_routine_failure(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_routine_failure(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.save_team_prospect(_user uuid,_mission uuid,_name text,_industry text,_website text,_city text,_country text,_key text,_namekey text,_citykey text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE row public.prospects%ROWTYPE; n integer;
BEGIN
PERFORM pg_advisory_xact_lock(hashtextextended(_user::text,85));
IF NOT EXISTS(SELECT 1 FROM public.agent_missions WHERE id=_mission AND user_id=_user AND prospect_id IS NULL AND status='running') THEN RAISE EXCEPTION 'Running account mission required'; END IF;
IF EXISTS(SELECT 1 FROM public.desk_settings WHERE user_id=_user AND (agents_paused OR ai_block_code IS NOT NULL)) THEN RAISE EXCEPTION 'Agents paused'; END IF;
SELECT * INTO row FROM public.prospects WHERE user_id=_user AND ((team_company_key=_key) OR (NULLIF(_website,'') IS NOT NULL AND lower(regexp_replace(split_part(regexp_replace(website,'^https?://','','i'),'/',1),'^www\.','','i'))=lower(regexp_replace(split_part(regexp_replace(_website,'^https?://','','i'),'/',1),'^www\.','','i')))) LIMIT 1;
IF row.id IS NOT NULL THEN RETURN jsonb_build_object('id',row.id,'created',false); END IF;
SELECT * INTO row FROM public.prospects WHERE user_id=_user AND regexp_replace(regexp_replace(replace(lower(business_name),'&',' and '),'\m(ltd|limited|llc|inc|incorporated|plc|gmbh|co|corp|corporation|company|llp|pty|sa|srl|bv|ag)\M\.?',' ','g'),'[^a-z0-9]+','','g')=_namekey AND regexp_replace(lower(coalesce(city,'')),'[^a-z0-9]+','','g')=_citykey LIMIT 1;
IF row.id IS NOT NULL THEN RETURN jsonb_build_object('id',row.id,'created',false); END IF;
SELECT count(*) INTO n FROM public.prospects WHERE source_mission_id=_mission;
IF n>=25 THEN RETURN jsonb_build_object('created',false,'capped',true); END IF;
INSERT INTO public.prospects(user_id,business_name,industry,website,city,country,source,source_mission_id,team_company_key) VALUES(_user,left(_name,200),left(_industry,200),NULLIF(_website,''),NULLIF(_city,''),NULLIF(_country,''),'rover_team',_mission,_key) RETURNING * INTO row;
INSERT INTO public.prospect_activities(user_id,prospect_id,kind,detail) VALUES(_user,row.id,'created','Created by Rover Team; review sourced company details.');
RETURN jsonb_build_object('id',row.id,'created',true);
END $$;