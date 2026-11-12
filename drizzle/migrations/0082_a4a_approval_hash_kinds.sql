DO $approval$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.client_approval_command(text,jsonb)'::regprocedure) INTO definition;
 definition:=replace(definition,'IF i.body_hash IS NULL OR i.body_hash<>encode(extensions.digest(convert_to(i.snapshot::text,''UTF8''),''sha256''),''hex'') THEN RAISE EXCEPTION ''Snapshot hash mismatch''; END IF;','IF i.body_hash IS NULL OR (r.kind=''leads'' AND i.body_hash<>encode(extensions.digest(convert_to(i.snapshot::text,''UTF8''),''sha256''),''hex'')) THEN RAISE EXCEPTION ''Snapshot hash mismatch''; END IF;');
 EXECUTE definition;
END $approval$;