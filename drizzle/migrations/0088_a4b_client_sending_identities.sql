CREATE TABLE public.sender_identities(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL,
 org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE,
 from_name text NOT NULL,
 from_email text NOT NULL,
 reply_to text,
 signature text NOT NULL DEFAULT '',
 physical_address text,
 daily_send_cap integer NOT NULL DEFAULT 50 CHECK(daily_send_cap BETWEEN 1 AND 10000),
 domain_verified boolean NOT NULL DEFAULT false,
 verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((org_id IS NULL AND space_id IS NULL) OR (org_id IS NOT NULL AND space_id IS NOT NULL))
);
REVOKE ALL ON public.sender_identities FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.sender_identities TO authenticated;
GRANT ALL ON public.sender_identities TO service_role;
ALTER TABLE public.sender_identities ENABLE ROW LEVEL SECURITY;
CREATE POLICY sender_identities_personal_read ON public.sender_identities FOR SELECT TO authenticated USING(org_id IS NULL AND space_id IS NULL AND user_id=auth.uid());
CREATE POLICY sender_identities_client_read ON public.sender_identities FOR SELECT TO authenticated USING(org_id IS NOT NULL AND space_id IS NOT NULL AND public.rover_scope_readable(org_id,space_id));
CREATE UNIQUE INDEX sender_identities_personal_email_idx ON public.sender_identities(user_id,lower(from_email)) WHERE org_id IS NULL;
CREATE INDEX sender_identities_client_idx ON public.sender_identities(org_id,space_id,lower(from_email));
ALTER TABLE public.outreach_messages ADD COLUMN sender_identity_id uuid REFERENCES public.sender_identities(id) ON DELETE SET NULL;
ALTER TABLE public.prospect_activities ADD COLUMN sender_identity_id uuid REFERENCES public.sender_identities(id) ON DELETE SET NULL;
ALTER TABLE public.client_share_items ADD COLUMN sender_identity_id uuid REFERENCES public.sender_identities(id) ON DELETE SET NULL;
CREATE INDEX outreach_messages_sender_idx ON public.outreach_messages(sender_identity_id);
CREATE INDEX prospect_activities_sender_day_idx ON public.prospect_activities(sender_identity_id,created_at) WHERE kind='sent';

CREATE FUNCTION public.client_sender_identity_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 u uuid:=auth.uid(); o uuid:=NULLIF(_data->>'orgId','')::uuid; s uuid:=NULLIF(_data->>'spaceId','')::uuid;
 existing public.sender_identities; d public.outreach_messages; identity_id uuid:=NULLIF(_data->>'identityId','')::uuid; result uuid;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF (o IS NULL)<>(s IS NULL) THEN RAISE EXCEPTION 'Invalid sender scope'; END IF;
 IF o IS NULL THEN
   IF _action<>'save' AND _action<>'assign' THEN RAISE EXCEPTION 'Unknown sender action'; END IF;
 ELSIF public.rover_scope_role(o,s) IS NULL THEN RAISE EXCEPTION 'Active client staff access required'; END IF;
 IF _action='save' THEN
   IF o IS NOT NULL AND public.workspace_role(o) NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager or admin required'; END IF;
   IF length(btrim(coalesce(_data->>'fromName',''))) NOT BETWEEN 1 AND 120 OR length(coalesce(_data->>'signature',''))>4000 OR length(coalesce(_data->>'physicalAddress',''))>1000 THEN RAISE EXCEPTION 'Invalid sender profile'; END IF;
   IF lower(btrim(coalesce(_data->>'fromEmail',''))) !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'Invalid from email'; END IF;
   IF NULLIF(btrim(_data->>'replyTo'),'') IS NOT NULL AND lower(btrim(_data->>'replyTo')) !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'Invalid reply-to email'; END IF;
   IF coalesce((_data->>'dailySendCap')::integer,50) NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Invalid daily send cap'; END IF;
   IF NULLIF(_data->>'id','') IS NOT NULL THEN
     SELECT * INTO existing FROM public.sender_identities WHERE id=(_data->>'id')::uuid FOR UPDATE;
     IF existing.id IS NULL OR existing.user_id IS DISTINCT FROM u AND existing.org_id IS NULL OR existing.org_id IS DISTINCT FROM o OR existing.space_id IS DISTINCT FROM s THEN RAISE EXCEPTION 'Sender identity not in this scope'; END IF;
     UPDATE public.sender_identities SET from_name=btrim(_data->>'fromName'),from_email=lower(btrim(_data->>'fromEmail')),reply_to=NULLIF(lower(btrim(_data->>'replyTo')),''),signature=coalesce(_data->>'signature',''),physical_address=NULLIF(btrim(_data->>'physicalAddress'),''),daily_send_cap=coalesce((_data->>'dailySendCap')::integer,50),updated_at=now() WHERE id=existing.id RETURNING id INTO result;
   ELSE
     INSERT INTO public.sender_identities(user_id,org_id,space_id,from_name,from_email,reply_to,signature,physical_address,daily_send_cap) VALUES(u,o,s,btrim(_data->>'fromName'),lower(btrim(_data->>'fromEmail')),NULLIF(lower(btrim(_data->>'replyTo')),''),coalesce(_data->>'signature',''),NULLIF(btrim(_data->>'physicalAddress'),''),coalesce((_data->>'dailySendCap')::integer,50)) RETURNING id INTO result;
   END IF;
   IF o IS NOT NULL THEN INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Client sender identity saved'); END IF;
   RETURN jsonb_build_object('id',result);
 ELSIF _action='assign' THEN
   SELECT * INTO d FROM public.outreach_messages WHERE id=(_data->>'draftId')::uuid FOR UPDATE;
   IF d.id IS NULL OR d.org_id IS DISTINCT FROM o OR d.space_id IS DISTINCT FROM s OR (o IS NULL AND d.user_id<>u) THEN RAISE EXCEPTION 'Draft not in this scope'; END IF;
   IF identity_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sender_identities si WHERE si.id=identity_id AND si.org_id IS NOT DISTINCT FROM o AND si.space_id IS NOT DISTINCT FROM s AND (o IS NOT NULL OR si.user_id=u)) THEN RAISE EXCEPTION 'Sender identity not in this scope'; END IF;
   UPDATE public.outreach_messages SET sender_identity_id=identity_id WHERE id=d.id;
   IF o IS NOT NULL THEN INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Draft sender identity changed'); END IF;
   RETURN jsonb_build_object('ok',true);
 END IF;
 RAISE EXCEPTION 'Unknown sender action';
END $$;
REVOKE ALL ON FUNCTION public.client_sender_identity_command(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.client_sender_identity_command(text,jsonb) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.portal_draft_edit_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE rid uuid; BEGIN IF NEW.content IS DISTINCT FROM OLD.content OR NEW.channel IS DISTINCT FROM OLD.channel OR NEW.sender_identity_id IS DISTINCT FROM OLD.sender_identity_id THEN NEW.client_approval_hash:=NULL; FOR rid IN UPDATE public.client_share_items SET decision='invalidated',decided_at=now() WHERE source_id=NEW.id AND body_hash IS NOT NULL AND decision<>'invalidated' RETURNING request_id LOOP PERFORM public.portal_request_status(rid); END LOOP; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.portal_draft_edit_guard() FROM PUBLIC,anon,authenticated;

DO $portal$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.client_portal_command(text,jsonb)'::regprocedure) INTO definition;
 definition:=replace(definition,'sid uuid; person record;','sid uuid; identity uuid; person record;');
 definition:=replace(definition,'FOREACH sid IN ARRAY ids LOOP','FOREACH sid IN ARRAY ids LOOP identity:=NULL;');
 definition:=replace(definition,'h:=encode(extensions.digest(convert_to(left(d.content,8000),''UTF8''),''sha256''),''hex'');','h:=encode(extensions.digest(convert_to(left(d.content,8000),''UTF8''),''sha256''),''hex''); identity:=d.sender_identity_id; IF identity IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sender_identities si WHERE si.id=identity AND si.org_id=o AND si.space_id=s) THEN RAISE EXCEPTION ''Sender identity not in this client''; END IF;');
 definition:=replace(definition,'snap:=jsonb_build_object(''channel'',d.channel,','snap:=jsonb_build_object(''sender'',(SELECT jsonb_build_object(''id'',si.id,''fromName'',si.from_name,''fromEmail'',si.from_email,''replyTo'',si.reply_to,''signature'',si.signature,''physicalAddress'',si.physical_address,''verified'',si.domain_verified) FROM public.sender_identities si WHERE si.id=identity),''channel'',d.channel,');
 definition:=replace(definition,'VALUES(rid,o,s,sid,snap,h);','VALUES(rid,o,s,sid,snap,h,identity);');
 definition:=replace(definition,'<>' || 'i.body_hash THEN UPDATE public.client_share_items','<>' || 'i.body_hash OR d.sender_identity_id IS DISTINCT FROM i.sender_identity_id THEN UPDATE public.client_share_items');
 EXECUTE definition;
END $portal$;
DO $approval$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.client_approval_command(text,jsonb)'::regprocedure) INTO definition;
 definition:=replace(definition,'<>' || 'i.body_hash THEN UPDATE public.client_share_items','<>' || 'i.body_hash OR d.sender_identity_id IS DISTINCT FROM i.sender_identity_id THEN UPDATE public.client_share_items');
 EXECUTE definition;
END $approval$;