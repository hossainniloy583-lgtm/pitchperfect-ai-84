DO $migration$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.prospect_merge(uuid,uuid)'::regprocedure) INTO definition;
 IF position('ELSIF public.rover_scope_role(k.org_id,k.space_id) NOT IN' IN definition) = 0 THEN
  RAISE EXCEPTION 'Expected merge role guard not found';
 END IF;
 definition := replace(definition, 'ELSIF public.rover_scope_role(k.org_id,k.space_id) NOT IN', 'ELSIF coalesce(public.rover_scope_role(k.org_id,k.space_id), '''') NOT IN');
 EXECUTE definition;
END $migration$;
REVOKE ALL ON FUNCTION public.prospect_merge(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.prospect_merge(uuid,uuid) TO authenticated,service_role;