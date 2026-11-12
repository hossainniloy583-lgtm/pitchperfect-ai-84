DO $sla$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.agency_sla_cards_for(uuid,uuid)'::regprocedure) INTO definition;
 definition:=replace(definition,'IF u IS NULL OR public.workspace_role(_org) IS NULL OR public.workspace_role(_org)=''guest'' THEN','IF u IS NULL OR NOT EXISTS(SELECT 1 FROM public.members WHERE org_id=_org AND user_id=u AND role<>''guest'') THEN');
 definition:=replace(definition,'AND public.rover_scope_readable(_org,sp.id)','AND (EXISTS(SELECT 1 FROM public.members m WHERE m.org_id=_org AND m.user_id=u AND m.role IN (''owner'',''admin'')) OR EXISTS(SELECT 1 FROM public.space_members sm WHERE sm.org_id=_org AND sm.space_id=sp.id AND sm.user_id=u))');
 EXECUTE definition;
END $sla$;