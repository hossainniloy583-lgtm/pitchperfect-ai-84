DO $sla$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.agency_sla_cards(uuid)'::regprocedure) INTO definition;
 definition:=replace(definition,'FUNCTION public.agency_sla_cards(_org uuid)','FUNCTION public.agency_sla_cards_for(_org uuid,_viewer uuid)');
 definition:=replace(definition,'u uuid:=auth.uid()','u uuid:=_viewer');
 EXECUTE definition;
END $sla$;
REVOKE ALL ON FUNCTION public.agency_sla_cards_for(uuid,uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.agency_sla_cards_for(uuid,uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.agency_sla_cards(_org uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.agency_sla_cards_for(_org,auth.uid()); $$;
REVOKE ALL ON FUNCTION public.agency_sla_cards(uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.agency_sla_cards(uuid) TO authenticated,service_role;
CREATE FUNCTION public.agency_sla_cards_as(_org uuid,_viewer uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.agency_sla_cards_for(_org,_viewer); $$;
REVOKE ALL ON FUNCTION public.agency_sla_cards_as(uuid,uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.agency_sla_cards_as(uuid,uuid) TO service_role;