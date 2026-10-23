CREATE OR REPLACE FUNCTION public.save_team_prospect(_user uuid,_mission uuid,_name text,_industry text,_website text,_city text,_country text,_key text,_namekey text,_citykey text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE row public.prospects%ROWTYPE; n integer;
BEGIN
PERFORM pg_advisory_xact_lock(hashtextextended(_user::text,85));
IF NOT EXISTS(SELECT 1 FROM public.agent_missions WHERE id=_mission AND user_id=_user AND prospect_id IS NULL AND status='running') THEN RAISE EXCEPTION 'Running account mission required'; END IF;
IF EXISTS(SELECT 1 FROM public.desk_settings WHERE user_id=_user AND (agents_paused OR ai_block_code IS NOT NULL)) THEN RAISE EXCEPTION 'Agents paused'; END IF;
SELECT * INTO row FROM public.prospects WHERE user_id=_user AND ((team_company_key=_key) OR (_website IS NOT NULL AND lower(regexp_replace(regexp_replace(split_part(regexp_replace(website,'^https?://','','i'),'/',1),'^www\.','','i'),'\.$',''))=lower(regexp_replace(regexp_replace(split_part(regexp_replace(_website,'^https?://','','i'),'/',1),'^www\.','','i'),'\.$','')))) LIMIT 1;
IF row.id IS NOT NULL THEN RETURN jsonb_build_object('id',row.id,'created',false); END IF;
SELECT count(*) INTO n FROM public.prospects WHERE source_mission_id=_mission;
IF n>=25 THEN RETURN jsonb_build_object('created',false,'capped',true); END IF;
INSERT INTO public.prospects(user_id,business_name,industry,website,city,country,source,source_mission_id,team_company_key) VALUES(_user,left(_name,200),left(_industry,200),_website,_city,_country,'rover_team',_mission,_key) RETURNING * INTO row;
INSERT INTO public.prospect_activities(user_id,prospect_id,kind,detail) VALUES(_user,row.id,'created','Created by Rover Team; review sourced company details.');
RETURN jsonb_build_object('id',row.id,'created',true);
END $$;
REVOKE ALL ON FUNCTION public.save_team_prospect(uuid,uuid,text,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_team_prospect(uuid,uuid,text,text,text,text,text,text,text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.limit_active_routines() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE cap integer:=0; billed text; n integer;
BEGIN
 IF NEW.status='active' THEN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,83));
 IF EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=NEW.user_id AND role='admin') THEN cap:=30;
 ELSE
 SELECT plan INTO billed FROM public.subscriptions WHERE user_id=NEW.user_id LIMIT 1;
 cap:=CASE billed WHEN 'Agency' THEN 30 WHEN 'Pro' THEN 10 WHEN 'Starter' THEN 2 ELSE 0 END;
 SELECT GREATEST(cap,COALESCE(max(CASE o.tier WHEN 'Agency' THEN 30 WHEN 'Pro' THEN 10 WHEN 'Starter' THEN 2 ELSE 0 END),0)) INTO cap FROM public.entitlement_overrides o WHERE user_id=NEW.user_id AND expires_at>now();
 END IF;
 SELECT count(*) INTO n FROM public.agent_routines WHERE user_id=NEW.user_id AND status='active' AND id<>NEW.id;
 IF n>=cap THEN RAISE EXCEPTION 'Active routine plan limit reached'; END IF;
 END IF;
 NEW.updated_at:=now();RETURN NEW;
END $$;