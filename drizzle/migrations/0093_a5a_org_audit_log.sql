CREATE TABLE public.org_audit_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE,
 actor_id uuid,
 action text NOT NULL,
 target_type text NOT NULL,
 target_id text,
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(metadata)='object' AND octet_length(metadata::text)<=2048),
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.org_audit_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.org_audit_events TO authenticated;
GRANT ALL ON public.org_audit_events TO service_role;
ALTER TABLE public.org_audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY org_audit_owner_admin_read ON public.org_audit_events FOR SELECT TO authenticated
 USING(public.workspace_role(org_id) IN ('owner','admin'));
CREATE INDEX org_audit_filter_idx ON public.org_audit_events(org_id,created_at DESC,action,actor_id,space_id);

CREATE FUNCTION public.org_audit_immutable_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF coalesce(current_setting('rover.retention_job',true),'')<>'on'
   AND coalesce(auth.jwt()->>'role','')<>'service_role' THEN
   RAISE EXCEPTION 'Organization audit events are append-only';
 END IF;
 RETURN COALESCE(NEW,OLD);
END $$;
REVOKE ALL ON FUNCTION public.org_audit_immutable_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER org_audit_immutable BEFORE UPDATE OR DELETE ON public.org_audit_events
 FOR EACH ROW EXECUTE FUNCTION public.org_audit_immutable_guard();

CREATE FUNCTION public.audit_org_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 j jsonb:=coalesce(to_jsonb(NEW),to_jsonb(OLD));
 o uuid;
 s uuid;
 a uuid;
 tid text;
 action_name text;
 meta jsonb:=jsonb_build_object('operation',lower(TG_OP));
BEGIN
 IF TG_TABLE_NAME='prospects' AND (TG_OP<>'UPDATE' OR
   (to_jsonb(OLD)->>'org_id' IS NOT DISTINCT FROM j->>'org_id' AND to_jsonb(OLD)->>'space_id' IS NOT DISTINCT FROM j->>'space_id')) THEN
   RETURN COALESCE(NEW,OLD);
 END IF;
 IF TG_TABLE_NAME='playbook_versions' THEN
   SELECT p.org_id,p.assigned_space_id INTO o,s FROM public.agent_playbooks p WHERE p.id=(j->>'playbook_id')::uuid;
 ELSE
   o:=nullif(j->>'org_id','')::uuid;
   s:=nullif(j->>'space_id','')::uuid;
 END IF;
 IF o IS NULL THEN RETURN COALESCE(NEW,OLD); END IF;
 IF TG_TABLE_NAME='spaces' THEN s:=coalesce(s,(j->>'id')::uuid); END IF;
 a:=coalesce(auth.uid(),nullif(j->>'updated_by','')::uuid,nullif(j->>'created_by','')::uuid,nullif(j->>'actor_id','')::uuid);
 tid:=coalesce(j->>'id',j->>'org_id',j->>'space_id');
 action_name:=TG_TABLE_NAME||'.'||lower(TG_OP);
 IF TG_TABLE_NAME='prospects' THEN action_name:='prospect.moved'; END IF;
 IF TG_TABLE_NAME='hubspot_sync_logs' THEN
   meta:=meta||jsonb_build_object('companies',coalesce((j->>'company_count')::integer,0),'contacts',coalesce((j->>'contact_count')::integer,0),'deals',coalesce((j->>'deal_count')::integer,0),'errors',coalesce((j->>'error_count')::integer,0),'status',j->>'status');
 ELSIF TG_TABLE_NAME='members' THEN
   meta:=meta||jsonb_build_object('role',j->>'role');
 ELSIF TG_TABLE_NAME='spaces' THEN
   meta:=meta||jsonb_build_object('archived',(j->>'archived_at') IS NOT NULL);
 END IF;
 INSERT INTO public.org_audit_events(org_id,space_id,actor_id,action,target_type,target_id,metadata)
 VALUES(o,s,a,action_name,TG_TABLE_NAME,tid,meta);
 RETURN COALESCE(NEW,OLD);
END $$;
REVOKE ALL ON FUNCTION public.audit_org_row() FROM PUBLIC,anon,authenticated;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['members','spaces','space_members','prospects','agent_playbooks','playbook_versions','client_approval_settings','client_share_requests','client_guardrails','client_service_targets','sender_identities','hubspot_connections','hubspot_sync_logs','agency_portal_domains','report_links','client_reports','org_settings'] LOOP
   EXECUTE format('CREATE TRIGGER a5a_audit_%I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_org_row()',t,t);
 END LOOP;
END $$;

CREATE FUNCTION public.audit_org_export(_org uuid,_count integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR public.workspace_role(_org) NOT IN ('owner','admin') THEN
   RAISE EXCEPTION 'Owner or admin required';
 END IF;
 INSERT INTO public.org_audit_events(org_id,actor_id,action,target_type,target_id,metadata)
 VALUES(_org,auth.uid(),'audit.exported','org_audit_events',_org::text,jsonb_build_object('rows',least(greatest(_count,0),5000)));
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.audit_org_export(uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.audit_org_export(uuid,integer) TO authenticated,service_role;