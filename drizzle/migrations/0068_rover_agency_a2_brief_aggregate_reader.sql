-- Service-only scheduled-reader adapter: the public aggregate still uses auth.uid(); cron supplies the already-checked recipient here.
CREATE OR REPLACE FUNCTION public.agency_overview_as(_org uuid,_viewer uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF _viewer IS NULL OR NOT EXISTS(SELECT 1 FROM public.members WHERE org_id=_org AND user_id=_viewer AND role IN ('owner','admin')) THEN
    RETURN jsonb_build_object('role',null,'clients','[]'::jsonb,'workload','[]'::jsonb);
  END IF;
  PERFORM set_config('request.jwt.claim.sub',_viewer::text,true);
  RETURN public.agency_overview(_org);
END $$;
REVOKE ALL ON FUNCTION public.agency_overview_as(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.agency_overview_as(uuid,uuid) TO service_role;
