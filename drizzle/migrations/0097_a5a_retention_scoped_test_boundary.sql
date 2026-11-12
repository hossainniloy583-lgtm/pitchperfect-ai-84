CREATE FUNCTION public.run_org_retention_scoped(_batch integer,_only_org uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 o record; c integer; batch integer:=least(greatest(coalesce(_batch,500),1),500);
 audit_count integer:=0; sync_count integer:=0; notification_count integer:=0; link_count integer:=0;
 ac integer; sc integer; nc integer; lc integer;
BEGIN
 IF coalesce(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 PERFORM set_config('rover.retention_job','on',true);
 FOR o IN SELECT g.id,coalesce(s.audit_retention_days,365) ad,coalesce(s.sync_log_retention_days,90) sd,coalesce(s.notification_retention_days,90) nd,coalesce(s.report_link_retention_days,30) rd
   FROM public.orgs g LEFT JOIN public.org_settings s ON s.org_id=g.id WHERE _only_org IS NULL OR g.id=_only_org LOOP
   ac:=0; sc:=0; nc:=0; lc:=0;
   DELETE FROM public.org_audit_events WHERE ctid IN(SELECT ctid FROM public.org_audit_events WHERE org_id=o.id AND created_at<now()-make_interval(days=>o.ad) LIMIT batch);
   GET DIAGNOSTICS c=ROW_COUNT; ac:=c; audit_count:=audit_count+c;
   DELETE FROM public.hubspot_sync_logs WHERE ctid IN(SELECT ctid FROM public.hubspot_sync_logs WHERE org_id=o.id AND created_at<now()-make_interval(days=>o.sd) LIMIT batch);
   GET DIAGNOSTICS c=ROW_COUNT; sc:=c; sync_count:=sync_count+c;
   DELETE FROM public.notifications WHERE ctid IN(SELECT ctid FROM public.notifications WHERE org_id=o.id AND created_at<now()-make_interval(days=>o.nd) LIMIT batch);
   GET DIAGNOSTICS c=ROW_COUNT; nc:=c; notification_count:=notification_count+c;
   DELETE FROM public.report_links WHERE ctid IN(SELECT ctid FROM public.report_links WHERE org_id=o.id AND expires_at<now()-make_interval(days=>o.rd) LIMIT batch);
   GET DIAGNOSTICS c=ROW_COUNT; lc:=c; link_count:=link_count+c;
   INSERT INTO public.org_audit_events(org_id,actor_id,action,target_type,target_id,metadata)
   VALUES(o.id,NULL,'retention.ran','org_settings',o.id::text,jsonb_build_object('audit',ac,'syncLogs',sc,'notifications',nc,'reportLinks',lc,'batch',batch));
 END LOOP;
 RETURN jsonb_build_object('audit',audit_count,'syncLogs',sync_count,'notifications',notification_count,'reportLinks',link_count);
END $$;
REVOKE ALL ON FUNCTION public.run_org_retention_scoped(integer,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_org_retention_scoped(integer,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.run_org_retention(_batch integer DEFAULT 500)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 SELECT public.run_org_retention_scoped(_batch,NULL)
$$;
REVOKE ALL ON FUNCTION public.run_org_retention(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_org_retention(integer) TO service_role;