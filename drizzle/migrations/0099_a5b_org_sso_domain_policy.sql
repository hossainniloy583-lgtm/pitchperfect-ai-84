ALTER TABLE public.org_settings
  ADD COLUMN allowed_email_domains text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN sso_auto_join boolean NOT NULL DEFAULT false,
  ADD COLUMN sso_only_staff boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.org_sso_required(_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT coalesce((SELECT s.sso_only_staff FROM public.members m JOIN public.org_settings s ON s.org_id=m.org_id
    WHERE m.org_id=_org AND m.user_id=auth.uid() AND m.role<>'guest'),false)
$$;
REVOKE ALL ON FUNCTION public.org_sso_required(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.org_sso_required(uuid) TO authenticated,service_role;

CREATE FUNCTION public.org_sso_satisfied(_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT auth.uid() IS NULL OR NOT public.org_sso_required(_org) OR EXISTS(
    SELECT 1 FROM jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) method
    WHERE method.value->>'method' IN ('oauth','sso','saml')
  )
$$;
REVOKE ALL ON FUNCTION public.org_sso_satisfied(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.org_sso_satisfied(uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.workspace_role(_org uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE WHEN public.org_mfa_satisfied(_org) AND public.org_sso_satisfied(_org) THEN (
    SELECT role FROM public.members WHERE org_id=_org AND user_id=auth.uid()
  ) END
$$;

CREATE OR REPLACE FUNCTION public.workspace_access(_org uuid,_space uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT public.org_mfa_satisfied(_org) AND public.org_sso_satisfied(_org) AND EXISTS(
   SELECT 1 FROM public.members m JOIN public.spaces s ON s.org_id=m.org_id
   WHERE m.org_id=_org AND m.user_id=auth.uid() AND s.id=_space
     AND (m.role IN ('owner','admin') OR EXISTS(
       SELECT 1 FROM public.space_members sm WHERE sm.org_id=_org AND sm.space_id=_space AND sm.user_id=auth.uid()
     ))
  )
$$;

CREATE OR REPLACE FUNCTION public.work_person_access(_org uuid,_space uuid,_user uuid,_allow_guest boolean DEFAULT true)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.org_mfa_satisfied(_org) AND public.org_sso_satisfied(_org) AND EXISTS(
    SELECT 1 FROM public.members m JOIN public.spaces s ON s.org_id=m.org_id
    WHERE m.org_id=_org AND s.id=_space AND m.user_id=_user
      AND (_allow_guest OR m.role<>'guest')
      AND (m.role IN ('owner','admin') OR EXISTS(
        SELECT 1 FROM public.space_members sm WHERE sm.org_id=_org AND sm.space_id=_space AND sm.user_id=_user
      ))
      AND (m.role<>'guest' OR public.chat_guest_space(_org,_space,_user))
  )
$$;

CREATE FUNCTION public.org_sso_command(_action text,_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  u uuid:=auth.uid(); o uuid:=(_data->>'orgId')::uuid; r text; s public.org_settings;
  domains text[]; auto_join boolean; only_staff boolean; d text;
BEGIN
  IF u IS NULL OR o IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT role INTO r FROM public.members WHERE org_id=o AND user_id=u;
  IF r IS NULL THEN RAISE EXCEPTION 'Workspace access required'; END IF;
  SELECT * INTO s FROM public.org_settings WHERE org_id=o;
  IF _action='status' THEN
    RETURN jsonb_build_object('orgId',o,'role',r,'allowedDomains',coalesce(s.allowed_email_domains,'{}'),
      'autoJoin',coalesce(s.sso_auto_join,false),'ssoOnlyStaff',coalesce(s.sso_only_staff,false),
      'required',public.org_sso_required(o),'satisfied',public.org_sso_satisfied(o));
  ELSIF _action='save' THEN
    IF r NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Owner or admin required'; END IF;
    SELECT array_agg(DISTINCT lower(btrim(value))) INTO domains FROM jsonb_array_elements_text(coalesce(_data->'allowedDomains','[]'::jsonb));
    domains:=coalesce(domains,'{}'::text[]);
    IF cardinality(domains)>20 THEN RAISE EXCEPTION 'At most 20 email domains are allowed'; END IF;
    FOREACH d IN ARRAY domains LOOP
      IF d !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$' THEN RAISE EXCEPTION 'Invalid email domain'; END IF;
    END LOOP;
    auto_join:=coalesce((_data->>'autoJoin')::boolean,false);
    only_staff:=coalesce((_data->>'ssoOnlyStaff')::boolean,false);
    IF auto_join AND cardinality(domains)=0 THEN RAISE EXCEPTION 'Add an allowed email domain before enabling auto-join'; END IF;
    INSERT INTO public.org_settings(org_id,allowed_email_domains,sso_auto_join,sso_only_staff,updated_by,updated_at)
    VALUES(o,domains,auto_join,only_staff,u,now()) ON CONFLICT(org_id) DO UPDATE SET
      allowed_email_domains=excluded.allowed_email_domains,sso_auto_join=excluded.sso_auto_join,
      sso_only_staff=excluded.sso_only_staff,updated_by=u,updated_at=now();
    RETURN jsonb_build_object('ok',true);
  END IF;
  RAISE EXCEPTION 'Unknown SSO action';
END $$;
REVOKE ALL ON FUNCTION public.org_sso_command(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.org_sso_command(text,jsonb) TO authenticated,service_role;

CREATE FUNCTION public.join_org_by_email_domain()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  u uuid:=auth.uid(); email text:=lower(coalesce(auth.jwt()->>'email','')); domain text:=split_part(email,'@',2);
  matches uuid[]; target uuid; inserted boolean:=false;
BEGIN
  IF u IS NULL OR email !~ '^[^@]+@[^@]+$' THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) method WHERE method.value->>'method' IN ('oauth','sso','saml')) THEN
    RETURN jsonb_build_object('joined',false,'reason','sso_required');
  END IF;
  IF NOT coalesce((public.consume_rate_limit(u::text,'org_domain_join',10,3600)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Domain join rate limit exceeded'; END IF;
  SELECT array_agg(s.org_id) INTO matches FROM public.org_settings s
  WHERE s.sso_auto_join AND domain=ANY(s.allowed_email_domains);
  IF coalesce(cardinality(matches),0)<>1 THEN RETURN jsonb_build_object('joined',false,'reason',CASE WHEN cardinality(matches)>1 THEN 'multiple_organizations' ELSE 'no_match' END); END IF;
  target:=matches[1];
  IF EXISTS(SELECT 1 FROM public.members WHERE org_id=target AND user_id=u) THEN RETURN jsonb_build_object('joined',false,'reason','already_member','orgId',target); END IF;
  INSERT INTO public.members(org_id,user_id,email,role) VALUES(target,u,email,'member') ON CONFLICT DO NOTHING;
  inserted:=found;
  IF inserted THEN
    INSERT INTO public.org_audit_events(org_id,actor_id,action,target_type,target_id,metadata)
    VALUES(target,u,'member.sso_auto_joined','member',u,'{"client_access":0}');
  END IF;
  RETURN jsonb_build_object('joined',inserted,'orgId',target,'clientAccess',0);
END $$;
REVOKE ALL ON FUNCTION public.join_org_by_email_domain() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.join_org_by_email_domain() TO authenticated,service_role;