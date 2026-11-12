CREATE FUNCTION public.org_domain_join(_user uuid,_email text,_methods jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  email text:=lower(coalesce(_email,'')); domain text:=split_part(email,'@',2);
  matches uuid[]; target uuid; inserted boolean:=false;
BEGIN
  IF _user IS NULL OR email !~ '^[^@]+@[^@]+$' THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(coalesce(_methods,'[]'::jsonb)) method WHERE method.value IN ('oauth','sso','saml')) THEN
    RETURN jsonb_build_object('joined',false,'reason','sso_required');
  END IF;
  IF NOT coalesce((public.consume_rate_limit(_user::text,'org_domain_join',10,3600)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Domain join rate limit exceeded'; END IF;
  SELECT array_agg(s.org_id) INTO matches FROM public.org_settings s
  WHERE s.sso_auto_join AND domain=ANY(s.allowed_email_domains);
  IF coalesce(cardinality(matches),0)<>1 THEN RETURN jsonb_build_object('joined',false,'reason',CASE WHEN cardinality(matches)>1 THEN 'multiple_organizations' ELSE 'no_match' END); END IF;
  target:=matches[1];
  IF EXISTS(SELECT 1 FROM public.members WHERE org_id=target AND user_id=_user) THEN RETURN jsonb_build_object('joined',false,'reason','already_member','orgId',target); END IF;
  INSERT INTO public.members(org_id,user_id,email,role) VALUES(target,_user,email,'member') ON CONFLICT DO NOTHING;
  inserted:=found;
  IF inserted THEN
    INSERT INTO public.org_audit_events(org_id,actor_id,action,target_type,target_id,metadata)
    VALUES(target,_user,'member.sso_auto_joined','member',_user,'{"client_access":0}');
  END IF;
  RETURN jsonb_build_object('joined',inserted,'orgId',target,'clientAccess',0);
END $$;
REVOKE ALL ON FUNCTION public.org_domain_join(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.org_domain_join(uuid,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.join_org_by_email_domain()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE methods jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(method.value->>'method'),'[]'::jsonb) INTO methods
  FROM jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) method;
  RETURN public.org_domain_join(auth.uid(),auth.jwt()->>'email',methods);
END $$;
REVOKE ALL ON FUNCTION public.join_org_by_email_domain() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.join_org_by_email_domain() TO authenticated,service_role;