ALTER TABLE public.org_settings
 ADD COLUMN audit_retention_days integer NOT NULL DEFAULT 365 CHECK(audit_retention_days BETWEEN 90 AND 3650),
 ADD COLUMN sync_log_retention_days integer NOT NULL DEFAULT 90 CHECK(sync_log_retention_days BETWEEN 7 AND 3650),
 ADD COLUMN notification_retention_days integer NOT NULL DEFAULT 90 CHECK(notification_retention_days BETWEEN 7 AND 3650),
 ADD COLUMN report_link_retention_days integer NOT NULL DEFAULT 30 CHECK(report_link_retention_days BETWEEN 1 AND 365);

CREATE OR REPLACE FUNCTION public.org_audit_immutable_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM public.orgs WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
 IF TG_OP='DELETE' AND coalesce(current_setting('rover.retention_job',true),'')='on' AND coalesce(auth.jwt()->>'role','')='service_role' THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'Organization audit events are append-only';
END $$;

CREATE FUNCTION public.org_retention_command(_action text,_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); o uuid:=(_data->>'orgId')::uuid; s public.org_settings;
BEGIN
 IF u IS NULL OR o IS NULL OR public.workspace_role(o) NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Owner or admin required'; END IF;
 SELECT * INTO s FROM public.org_settings WHERE org_id=o;
 IF _action='status' THEN RETURN jsonb_build_object(
   'auditDays',coalesce(s.audit_retention_days,365),'syncLogDays',coalesce(s.sync_log_retention_days,90),
   'notificationDays',coalesce(s.notification_retention_days,90),'reportLinkDays',coalesce(s.report_link_retention_days,30));
 ELSIF _action='save' THEN
   IF (_data->>'auditDays')::integer NOT BETWEEN 90 AND 3650 OR (_data->>'syncLogDays')::integer NOT BETWEEN 7 AND 3650
     OR (_data->>'notificationDays')::integer NOT BETWEEN 7 AND 3650 OR (_data->>'reportLinkDays')::integer NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'Invalid retention period'; END IF;
   INSERT INTO public.org_settings(org_id,audit_retention_days,sync_log_retention_days,notification_retention_days,report_link_retention_days,updated_by,updated_at)
   VALUES(o,(_data->>'auditDays')::integer,(_data->>'syncLogDays')::integer,(_data->>'notificationDays')::integer,(_data->>'reportLinkDays')::integer,u,now())
   ON CONFLICT(org_id) DO UPDATE SET audit_retention_days=excluded.audit_retention_days,sync_log_retention_days=excluded.sync_log_retention_days,notification_retention_days=excluded.notification_retention_days,report_link_retention_days=excluded.report_link_retention_days,updated_by=u,updated_at=now();
   RETURN jsonb_build_object('ok',true);
 END IF;
 RAISE EXCEPTION 'Unknown retention action';
END $$;
REVOKE ALL ON FUNCTION public.org_retention_command(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.org_retention_command(text,jsonb) TO authenticated,service_role;

CREATE FUNCTION public.run_org_retention(_batch integer DEFAULT 500)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 o record; c integer; batch integer:=least(greatest(coalesce(_batch,500),1),500);
 audit_count integer:=0; sync_count integer:=0; notification_count integer:=0; link_count integer:=0;
BEGIN
 IF coalesce(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 PERFORM set_config('rover.retention_job','on',true);
 FOR o IN SELECT g.id,coalesce(s.audit_retention_days,365) ad,coalesce(s.sync_log_retention_days,90) sd,coalesce(s.notification_retention_days,90) nd,coalesce(s.report_link_retention_days,30) rd
   FROM public.orgs g LEFT JOIN public.org_settings s ON s.org_id=g.id LOOP
   DELETE FROM public.org_audit_events WHERE ctid IN(SELECT ctid FROM public.org_audit_events WHERE org_id=o.id AND created_at<now()-make_interval(days=>o.ad) LIMIT batch);
   GET DIAGNOSTICS c=ROW_COUNT; audit_count:=audit_count+c;
   DELETE FROM public.hubspot_sync_logs WHERE ctid IN(SELECT ctid FROM public.hubspot_sync_logs WHERE org_id=o.id AND created_at<now()-make_interval(days=>o.sd) LIMIT batch);
   GET DIAGNOSTICS c=ROW_COUNT; sync_count:=sync_count+c;
   DELETE FROM public.notifications WHERE ctid IN(SELECT ctid FROM public.notifications WHERE org_id=o.id AND created_at<now()-make_interval(days=>o.nd) LIMIT batch);
   GET DIAGNOSTICS c=ROW_COUNT; notification_count:=notification_count+c;
   DELETE FROM public.report_links WHERE ctid IN(SELECT ctid FROM public.report_links WHERE org_id=o.id AND expires_at<now()-make_interval(days=>o.rd) LIMIT batch);
   GET DIAGNOSTICS c=ROW_COUNT; link_count:=link_count+c;
   INSERT INTO public.org_audit_events(org_id,actor_id,action,target_type,target_id,metadata)
   VALUES(o.id,NULL,'retention.ran','org_settings',o.id::text,jsonb_build_object('audit',audit_count,'syncLogs',sync_count,'notifications',notification_count,'reportLinks',link_count,'batch',batch));
 END LOOP;
 RETURN jsonb_build_object('audit',audit_count,'syncLogs',sync_count,'notifications',notification_count,'reportLinks',link_count);
END $$;
REVOKE ALL ON FUNCTION public.run_org_retention(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_org_retention(integer) TO service_role;