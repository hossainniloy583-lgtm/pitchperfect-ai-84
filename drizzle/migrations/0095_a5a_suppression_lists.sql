CREATE TABLE public.suppression_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL,
 org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('email','domain')),
 value_hash text NOT NULL CHECK(value_hash ~ '^[0-9a-f]{64}$'),
 display text NOT NULL CHECK(length(display) BETWEEN 3 AND 320),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((org_id IS NULL AND space_id IS NULL) OR org_id IS NOT NULL)
);
REVOKE ALL ON public.suppression_entries FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.suppression_entries TO authenticated;
GRANT ALL ON public.suppression_entries TO service_role;
ALTER TABLE public.suppression_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY suppression_personal_read ON public.suppression_entries FOR SELECT TO authenticated USING(org_id IS NULL AND space_id IS NULL AND user_id=auth.uid());
CREATE POLICY suppression_org_read ON public.suppression_entries FOR SELECT TO authenticated USING(org_id IS NOT NULL AND space_id IS NULL AND public.workspace_role(org_id) IN ('owner','admin','manager','member'));
CREATE POLICY suppression_client_read ON public.suppression_entries FOR SELECT TO authenticated USING(org_id IS NOT NULL AND space_id IS NOT NULL AND public.rover_scope_readable(org_id,space_id));
CREATE UNIQUE INDEX suppression_scope_value_unique ON public.suppression_entries(user_id,COALESCE(org_id,'00000000-0000-0000-0000-000000000000'::uuid),COALESCE(space_id,'00000000-0000-0000-0000-000000000000'::uuid),kind,value_hash);
CREATE INDEX suppression_scope_lookup ON public.suppression_entries(org_id,space_id,kind,display);

CREATE FUNCTION public.suppression_match(_user uuid,_org uuid,_space uuid,_email text,_domain text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE
 e text:=lower(btrim(coalesce(_email,''))); d text:=lower(btrim(coalesce(_domain,''))); ed text;
 h text:=CASE WHEN e<>'' THEN encode(extensions.digest(convert_to(e,'UTF8'),'sha256'),'hex') END;
 domains text[]:=ARRAY[]::text[]; part text; pieces text[]; n integer; reason text;
BEGIN
 IF _user IS NULL OR (_org IS NULL AND _space IS NOT NULL) OR (_org IS NOT NULL AND _space IS NULL) THEN
   IF _org IS NOT NULL OR _space IS NOT NULL THEN NULL; END IF;
 END IF;
 ed:=nullif(split_part(e,'@',2),'');
 FOREACH part IN ARRAY ARRAY[d,ed] LOOP
   CONTINUE WHEN part IS NULL OR part='';
   part:=regexp_replace(part,'^https?://',''); part:=split_part(part,'/',1); part:=regexp_replace(part,'^www\.',''); part:=rtrim(part,'.');
   pieces:=string_to_array(part,'.');
   FOR n IN 1..greatest(array_length(pieces,1)-1,1) LOOP
     domains:=domains||array_to_string(pieces[n:],'.');
   END LOOP;
 END LOOP;
 SELECT CASE WHEN se.org_id IS NULL THEN 'personal list' WHEN se.space_id IS NOT NULL THEN 'client list' ELSE 'org list' END INTO reason
 FROM public.suppression_entries se
 WHERE se.user_id IS NOT NULL
   AND ((_org IS NULL AND se.org_id IS NULL AND se.user_id=_user) OR (_org IS NOT NULL AND se.org_id=_org AND (se.space_id IS NULL OR se.space_id=_space)))
   AND ((se.kind='email' AND h IS NOT NULL AND se.value_hash=h) OR (se.kind='domain' AND se.display=ANY(domains)))
 ORDER BY CASE WHEN se.space_id=_space AND _space IS NOT NULL THEN 0 WHEN se.org_id IS NOT NULL THEN 1 ELSE 2 END LIMIT 1;
 RETURN reason;
END $$;
REVOKE ALL ON FUNCTION public.suppression_match(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.suppression_match(uuid,uuid,uuid,text,text) TO service_role;

CREATE FUNCTION public.suppression_assert_prospect(_user uuid,_org uuid,_space uuid,_prospect uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r record; p record; reason text;
BEGIN
 SELECT website INTO p FROM public.prospects WHERE id=_prospect AND org_id IS NOT DISTINCT FROM _org AND space_id IS NOT DISTINCT FROM _space AND (_org IS NOT NULL OR user_id=_user);
 IF NOT FOUND THEN RAISE EXCEPTION 'Prospect not found'; END IF;
 reason:=public.suppression_match(_user,_org,_space,NULL,p.website);
 IF reason IS NOT NULL THEN RAISE EXCEPTION 'Suppressed: prospect is on the %',reason; END IF;
 FOR r IN SELECT email,company_domain,company_website FROM public.leads WHERE prospect_id=_prospect AND org_id IS NOT DISTINCT FROM _org AND space_id IS NOT DISTINCT FROM _space AND (_org IS NOT NULL OR user_id=_user) LOOP
   reason:=public.suppression_match(_user,_org,_space,r.email,coalesce(r.company_domain,r.company_website));
   IF reason IS NOT NULL THEN RAISE EXCEPTION 'Suppressed: contact is on the %',reason; END IF;
 END LOOP;
 FOR r IN SELECT email FROM public.contacts WHERE prospect_id=_prospect AND org_id IS NOT DISTINCT FROM _org AND space_id IS NOT DISTINCT FROM _space AND (_org IS NOT NULL OR user_id=_user) LOOP
   reason:=public.suppression_match(_user,_org,_space,r.email,NULL);
   IF reason IS NOT NULL THEN RAISE EXCEPTION 'Suppressed: contact is on the %',reason; END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.suppression_assert_prospect(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.suppression_assert_prospect(uuid,uuid,uuid,uuid) TO service_role;

CREATE FUNCTION public.suppression_share_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d record;
BEGIN
 IF TG_OP='INSERT' OR NEW.decision IN ('pending','approved') THEN
   SELECT id,prospect_id,user_id,org_id,space_id INTO d FROM public.outreach_messages WHERE id=NEW.source_id;
   IF FOUND THEN PERFORM public.suppression_assert_prospect(d.user_id,d.org_id,d.space_id,d.prospect_id); END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.suppression_share_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER suppression_share_guard BEFORE INSERT OR UPDATE OF decision ON public.client_share_items FOR EACH ROW EXECUTE FUNCTION public.suppression_share_guard();

CREATE FUNCTION public.suppression_command(_action text,_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 u uuid:=auth.uid(); o uuid:=nullif(_data->>'orgId','')::uuid; s uuid:=nullif(_data->>'spaceId','')::uuid;
 entry jsonb; k text; v text; h text; masked text; domain text; added integer:=0; rid uuid; existing record; role text;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF o IS NULL AND s IS NOT NULL THEN RAISE EXCEPTION 'Invalid suppression scope'; END IF;
 IF o IS NULL THEN role:='owner'; ELSIF s IS NOT NULL THEN
   IF public.rover_scope_role(o,s) IS NULL THEN RAISE EXCEPTION 'Active client staff access required'; END IF;
   role:=public.workspace_role(o);
 ELSE role:=public.workspace_role(o); END IF;
 IF o IS NOT NULL AND role NOT IN ('owner','admin','manager','member') THEN RAISE EXCEPTION 'Staff access required'; END IF;
 IF _action='remove' THEN
   IF o IS NOT NULL AND role NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Members can add but cannot remove suppressions'; END IF;
   rid:=(_data->>'id')::uuid;
   SELECT * INTO existing FROM public.suppression_entries WHERE id=rid FOR UPDATE;
   IF existing.id IS NULL OR existing.org_id IS NOT DISTINCT FROM o OR existing.space_id IS NOT DISTINCT FROM s OR (o IS NULL AND existing.user_id<>u) THEN RAISE EXCEPTION 'Suppression not in this scope'; END IF;
   DELETE FROM public.suppression_entries WHERE id=rid;
   RETURN jsonb_build_object('ok',true);
 END IF;
 IF _action NOT IN ('add','import') THEN RAISE EXCEPTION 'Unknown suppression action'; END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(CASE WHEN _action='add' THEN jsonb_build_array(_data->'entry') ELSE coalesce(_data->'entries','[]'::jsonb) END) LOOP
   k:=lower(btrim(coalesce(entry->>'kind',''))); v:=lower(btrim(coalesce(entry->>'value','')));
   IF k NOT IN ('email','domain') OR length(v)>320 THEN RAISE EXCEPTION 'Invalid suppression entry'; END IF;
   IF k='email' THEN
     IF v !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'Invalid suppressed email'; END IF;
     domain:=split_part(v,'@',2); masked:=left(split_part(v,'@',1),1)||'***@'||domain;
   ELSE
     domain:=regexp_replace(v,'^https?://',''); domain:=split_part(domain,'/',1); domain:=regexp_replace(domain,'^www\.',''); domain:=rtrim(domain,'.');
     IF domain !~ '^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' THEN RAISE EXCEPTION 'Invalid suppressed domain'; END IF;
     masked:=domain;
   END IF;
   h:=encode(extensions.digest(convert_to(CASE WHEN k='email' THEN v ELSE domain END,'UTF8'),'sha256'),'hex');
   IF NOT EXISTS(SELECT 1 FROM public.suppression_entries se WHERE se.user_id=(CASE WHEN o IS NULL THEN u ELSE se.user_id END) AND se.org_id IS NOT DISTINCT FROM o AND se.space_id IS NOT DISTINCT FROM s AND se.kind=k AND se.value_hash=h AND (o IS NOT NULL OR se.user_id=u)) THEN
     INSERT INTO public.suppression_entries(user_id,org_id,space_id,kind,value_hash,display,created_by) VALUES(u,o,s,k,h,masked,u); added:=added+1;
   END IF;
 END LOOP;
 RETURN jsonb_build_object('added',added);
END $$;
REVOKE ALL ON FUNCTION public.suppression_command(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.suppression_command(text,jsonb) TO authenticated,service_role;

CREATE TRIGGER a5a_audit_suppression_entries AFTER INSERT OR UPDATE OR DELETE ON public.suppression_entries FOR EACH ROW EXECUTE FUNCTION public.audit_org_row();