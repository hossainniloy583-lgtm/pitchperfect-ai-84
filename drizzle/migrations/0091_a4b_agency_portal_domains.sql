CREATE TABLE public.agency_portal_domains(
 org_id uuid PRIMARY KEY REFERENCES public.orgs(id) ON DELETE CASCADE,
 domain text NOT NULL UNIQUE,
 verification_token text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified')),
 failure_reason text,
 verified_at timestamptz,
 last_checked_at timestamptz,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.agency_portal_domains FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.agency_portal_domains TO authenticated;
GRANT ALL ON public.agency_portal_domains TO service_role;
ALTER TABLE public.agency_portal_domains ENABLE ROW LEVEL SECURITY;
CREATE POLICY agency_portal_domains_owner_read ON public.agency_portal_domains FOR SELECT TO authenticated USING(public.workspace_role(org_id) IN ('owner','admin'));
CREATE FUNCTION public.agency_domain_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); o uuid:=(_data->>'orgId')::uuid; d text:=lower(btrim(coalesce(_data->>'domain',''))); t text:=coalesce(_data->>'token','');
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF public.workspace_role(o) NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Owner or admin required'; END IF;
 IF _action='save' THEN
   IF length(d)<4 OR length(d)>253 OR d !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$' THEN RAISE EXCEPTION 'Enter a valid domain name'; END IF;
   IF length(t)<20 OR length(t)>128 OR t !~ '^[A-Za-z0-9_-]+$' THEN RAISE EXCEPTION 'Invalid verification token'; END IF;
   INSERT INTO public.agency_portal_domains(org_id,domain,verification_token,created_by) VALUES(o,d,t,u)
   ON CONFLICT(org_id) DO UPDATE SET domain=excluded.domain,verification_token=excluded.verification_token,status='pending',failure_reason=NULL,verified_at=NULL,last_checked_at=NULL,updated_at=now();
   RETURN (SELECT to_jsonb(row) FROM (SELECT org_id,domain,verification_token,status,failure_reason,verified_at,last_checked_at,created_at,updated_at FROM public.agency_portal_domains WHERE org_id=o) row);
 ELSIF _action='remove' THEN
   DELETE FROM public.agency_portal_domains WHERE org_id=o; RETURN jsonb_build_object('ok',true);
 END IF;
 RAISE EXCEPTION 'Unknown domain action';
END $$;
REVOKE ALL ON FUNCTION public.agency_domain_command(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.agency_domain_command(text,jsonb) TO authenticated,service_role;