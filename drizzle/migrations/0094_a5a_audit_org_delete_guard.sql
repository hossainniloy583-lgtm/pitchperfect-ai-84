CREATE OR REPLACE FUNCTION public.audit_org_row()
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
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM public.orgs WHERE id=o) THEN RETURN OLD; END IF;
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