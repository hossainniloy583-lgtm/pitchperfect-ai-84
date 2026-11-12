DO $portal$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.client_portal_command(text,jsonb)'::regprocedure) INTO definition;
 definition:=replace(definition,'INSERT INTO public.client_share_items(request_id,org_id,space_id,source_id,snapshot,body_hash) VALUES(rid,o,s,sid,snap,h,identity);','INSERT INTO public.client_share_items(request_id,org_id,space_id,source_id,snapshot,body_hash,sender_identity_id) VALUES(rid,o,s,sid,snap,h,identity);');
 EXECUTE definition;
END $portal$;