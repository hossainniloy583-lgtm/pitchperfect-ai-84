CREATE TABLE public.client_approval_settings(
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  space_id uuid PRIMARY KEY REFERENCES public.spaces(id) ON DELETE CASCADE,
  manager_review_for text[] NOT NULL DEFAULT '{}',
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_approval_kinds_chk CHECK (manager_review_for <@ ARRAY['outreach','leads','reports']::text[])
);
REVOKE ALL ON public.client_approval_settings FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.client_approval_settings TO authenticated; GRANT ALL ON public.client_approval_settings TO service_role;
ALTER TABLE public.client_approval_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_approval_settings_read ON public.client_approval_settings FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id));
ALTER TABLE public.client_share_requests DROP CONSTRAINT client_share_requests_status_check;
ALTER TABLE public.client_share_requests ADD CONSTRAINT client_share_requests_status_check CHECK(status IN ('pending_manager','pending','approved','rejected','invalidated'));
ALTER TABLE public.client_share_requests
  ADD COLUMN manager_required boolean NOT NULL DEFAULT false,
  ADD COLUMN manager_decision_by uuid,
  ADD COLUMN manager_decided_at timestamptz;
ALTER TABLE public.client_reports
  ADD COLUMN manager_required boolean NOT NULL DEFAULT false,
  ADD COLUMN body_hash text,
  ADD COLUMN manager_decision_by uuid,
  ADD COLUMN manager_decided_at timestamptz;
CREATE FUNCTION public.client_lead_edit_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE rid uuid;
BEGIN
  IF NEW.business_name IS DISTINCT FROM OLD.business_name OR NEW.website IS DISTINCT FROM OLD.website OR NEW.industry IS DISTINCT FROM OLD.industry OR NEW.city IS DISTINCT FROM OLD.city OR NEW.country IS DISTINCT FROM OLD.country OR NEW.opportunity_score IS DISTINCT FROM OLD.opportunity_score OR NEW.top_opportunity IS DISTINCT FROM OLD.top_opportunity THEN
    FOR rid IN UPDATE public.client_share_items i SET decision='invalidated',decided_at=now() FROM public.client_share_requests r WHERE r.id=i.request_id AND r.kind='leads' AND i.source_id=NEW.id AND i.decision<>'invalidated' RETURNING i.request_id LOOP PERFORM public.portal_request_status(rid); END LOOP;
  END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.client_lead_edit_guard() FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.client_lead_edit_guard() TO service_role;
CREATE TRIGGER client_lead_edit BEFORE UPDATE ON public.prospects FOR EACH ROW EXECUTE FUNCTION public.client_lead_edit_guard();
DO $portal$ DECLARE definition text; BEGIN
  SELECT pg_get_functiondef('public.client_portal_command(text,jsonb)'::regprocedure) INTO definition;
  definition:=replace(definition,'DECLARE u uuid:=auth.uid(); o uuid; s uuid;','DECLARE u uuid:=auth.uid(); o uuid; s uuid; required boolean:=false;');
  definition:=replace(definition,'INSERT INTO public.client_share_requests(org_id,space_id,created_by,kind,title,shared_at,review_task_id) VALUES(o,s,u,_data->>''kind'',CASE WHEN _data->>''kind''=''leads'' THEN ''Lead list'' ELSE ''Outreach drafts'' END,now(),tid) RETURNING id INTO rid;','SELECT EXISTS(SELECT 1 FROM public.client_approval_settings WHERE org_id=o AND space_id=s AND (CASE WHEN _data->>''kind''=''leads'' THEN ''leads'' ELSE ''outreach'' END)=ANY(manager_review_for)) INTO required; INSERT INTO public.client_share_requests(org_id,space_id,created_by,kind,title,shared_at,review_task_id,status,manager_required) VALUES(o,s,u,_data->>''kind'',CASE WHEN _data->>''kind''=''leads'' THEN ''Lead list'' ELSE ''Outreach drafts'' END,CASE WHEN required THEN NULL ELSE now() END,tid,CASE WHEN required THEN ''pending_manager'' ELSE ''pending'' END,required) RETURNING id INTO rid;');
  definition:=replace(definition,'snap:=jsonb_build_object(''company'',p.business_name,''website'',p.website,''industry'',p.industry,''location'',concat_ws('', '',p.city,p.country),''fitScore'',p.opportunity_score,''reason'',split_part(coalesce(p.top_opportunity,''''),E''\n'',1)); h:=NULL;','snap:=jsonb_build_object(''company'',p.business_name,''website'',p.website,''industry'',p.industry,''location'',concat_ws('', '',p.city,p.country),''fitScore'',p.opportunity_score,''reason'',split_part(coalesce(p.top_opportunity,''''),E''\n'',1)); h:=encode(extensions.digest(convert_to(snap::text,''UTF8''),''sha256''),''hex'');');
  definition:=replace(definition,'IF i.body_hash IS NOT NULL THEN SELECT * INTO d FROM public.outreach_messages','IF r.kind=''drafts'' AND i.body_hash IS NOT NULL THEN SELECT * INTO d FROM public.outreach_messages');
  definition:=replace(definition,'m.role=''guest'' LOOP PERFORM public.inbox_notify','m.role=''guest'' AND NOT required LOOP PERFORM public.inbox_notify');
  definition:=replace(definition,'RETURN jsonb_build_object(''id'',rid);','RETURN jsonb_build_object(''id'',rid,''state'',CASE WHEN required THEN ''pending_manager'' ELSE ''pending_client'' END);');
  EXECUTE definition;
END $portal$;
DO $report$ DECLARE definition text; BEGIN
  SELECT pg_get_functiondef('public.client_report_command(text,jsonb)'::regprocedure) INTO definition;
  definition:=replace(definition,'DECLARE u uuid:=auth.uid(); o uuid; s uuid; rid uuid;','DECLARE u uuid:=auth.uid(); o uuid; s uuid; required boolean:=false; h text; rid uuid;');
  definition:=replace(definition,'IF r.shared_at IS NOT NULL THEN RETURN jsonb_build_object(''id'',r.id); END IF;','IF r.shared_at IS NOT NULL THEN RETURN jsonb_build_object(''id'',r.id); END IF; SELECT EXISTS(SELECT 1 FROM public.client_approval_settings WHERE org_id=o AND space_id=s AND ''reports''=ANY(manager_review_for)) INTO required; h:=encode(extensions.digest(convert_to(r.snapshot::text,''UTF8''),''sha256''),''hex''); IF required THEN UPDATE public.client_reports SET manager_required=true,body_hash=h WHERE id=r.id; INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,''Client report waiting for manager review''); RETURN jsonb_build_object(''id'',r.id,''state'',''pending_manager''); END IF;');
  definition:=replace(definition,'UPDATE public.client_reports SET shared_at=now(),notice_task_id=tid WHERE id=r.id;','UPDATE public.client_reports SET shared_at=now(),notice_task_id=tid,body_hash=h WHERE id=r.id;');
  EXECUTE definition;
END $report$;
CREATE FUNCTION public.client_approval_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  u uuid:=auth.uid(); o uuid; s uuid; r public.client_share_requests; report public.client_reports;
  i public.client_share_items; d public.outreach_messages; decision text:=_data->>'decision';
  tid uuid; lid uuid; sid uuid; recipient record;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT coalesce((public.consume_rate_limit(u::text,'approval_write',30,60)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Approval rate limit exceeded'; END IF;
  IF _action='settings' THEN
    o:=(_data->>'orgId')::uuid; s:=(_data->>'spaceId')::uuid;
    IF public.rover_scope_role(o,s) IS NULL OR public.workspace_role(o) NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager or admin required'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(COALESCE(_data->'managerReviewFor','[]'::jsonb)) x WHERE x.value NOT IN ('outreach','leads','reports')) THEN RAISE EXCEPTION 'Invalid review kind'; END IF;
    INSERT INTO public.client_approval_settings(org_id,space_id,manager_review_for,updated_by) VALUES(o,s,COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'managerReviewFor')),'{}'),u)
    ON CONFLICT(space_id) DO UPDATE SET manager_review_for=excluded.manager_review_for,updated_by=u,updated_at=now();
    INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Client approval settings changed'); RETURN jsonb_build_object('ok',true);
  ELSIF _action IN ('decide_request','decide_report') THEN
    IF _action='decide_request' THEN SELECT * INTO r FROM public.client_share_requests WHERE id=(_data->>'requestId')::uuid FOR UPDATE; o:=r.org_id; s:=r.space_id;
    ELSE SELECT * INTO report FROM public.client_reports WHERE id=(_data->>'reportId')::uuid FOR UPDATE; o:=report.org_id; s:=report.space_id; END IF;
    IF public.rover_scope_role(o,s) IS NULL OR public.workspace_role(o) NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager or admin required'; END IF;
    IF decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Invalid manager decision'; END IF;
    IF _action='decide_request' THEN
      IF r.id IS NULL OR r.status<>'pending_manager' OR r.shared_at IS NOT NULL THEN RAISE EXCEPTION 'No manager review is waiting'; END IF;
      IF r.created_by=u THEN RAISE EXCEPTION 'You cannot approve your own item'; END IF;
      FOR i IN SELECT * FROM public.client_share_items WHERE request_id=r.id FOR UPDATE LOOP
        IF i.body_hash IS NULL OR i.body_hash<>encode(extensions.digest(convert_to(i.snapshot::text,'UTF8'),'sha256'),'hex') THEN RAISE EXCEPTION 'Snapshot hash mismatch'; END IF;
        IF r.kind='drafts' THEN SELECT * INTO d FROM public.outreach_messages WHERE id=i.source_id AND org_id=o AND space_id=s FOR UPDATE;
          IF d.id IS NULL OR encode(extensions.digest(convert_to(left(d.content,8000),'UTF8'),'sha256'),'hex')<>i.body_hash THEN UPDATE public.client_share_items SET decision='invalidated' WHERE id=i.id; PERFORM public.portal_request_status(r.id); RAISE EXCEPTION 'Draft changed; approval reset'; END IF;
        END IF;
      END LOOP;
      UPDATE public.client_share_requests SET status=CASE WHEN decision='approved' THEN 'pending' ELSE 'rejected' END,shared_at=CASE WHEN decision='approved' THEN now() ELSE NULL END,manager_decision_by=u,manager_decided_at=now() WHERE id=r.id;
      IF decision='rejected' THEN UPDATE public.client_share_items SET decision='rejected',decided_by=u,decided_at=now() WHERE request_id=r.id AND decision='pending'; END IF;
      FOR recipient IN SELECT m.user_id FROM public.members m JOIN public.space_members sm ON sm.org_id=m.org_id AND sm.user_id=m.user_id WHERE m.org_id=o AND sm.space_id=s AND m.role='guest' AND decision='approved' LOOP PERFORM public.inbox_notify(o,recipient.user_id,'task_status','task',r.review_task_id,u,s,'client-share:'||r.id::text); END LOOP;
      INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Manager approval decision recorded'); RETURN jsonb_build_object('id',r.id,'state',CASE WHEN decision='approved' THEN 'pending_client' ELSE 'rejected' END);
    ELSE
      IF report.id IS NULL OR report.shared_at IS NOT NULL OR NOT report.manager_required THEN RAISE EXCEPTION 'No manager report review is waiting'; END IF;
      IF report.created_by=u THEN RAISE EXCEPTION 'You cannot approve your own item'; END IF;
      IF report.body_hash IS NULL OR report.body_hash<>encode(extensions.digest(convert_to(report.snapshot::text,'UTF8'),'sha256'),'hex') THEN RAISE EXCEPTION 'Report hash mismatch'; END IF;
      IF decision='rejected' THEN UPDATE public.client_reports SET manager_decision_by=u,manager_decided_at=now() WHERE id=report.id; RETURN jsonb_build_object('id',report.id,'state','rejected'); END IF;
      SELECT id INTO lid FROM public.task_lists WHERE space_id=s AND archived_at IS NULL ORDER BY created_at LIMIT 1; SELECT id INTO sid FROM public.task_statuses WHERE space_id=s AND category='todo' LIMIT 1;
      INSERT INTO public.tasks(org_id,space_id,list_id,status_id,title,created_by,client_visible) VALUES(o,s,lid,sid,'Client report available',report.created_by,true) RETURNING id INTO tid;
      UPDATE public.client_reports SET shared_at=now(),notice_task_id=tid,manager_decision_by=u,manager_decided_at=now() WHERE id=report.id;
      FOR recipient IN SELECT m.user_id FROM public.members m JOIN public.space_members sm ON sm.org_id=m.org_id AND sm.user_id=m.user_id WHERE m.org_id=o AND sm.space_id=s AND m.role='guest' LOOP PERFORM public.inbox_notify(o,recipient.user_id,'task_status','task',tid,u,s,'client-report:'||report.id::text); END LOOP;
      INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Manager approved client report'); RETURN jsonb_build_object('id',report.id,'state','shared');
    END IF;
  ELSE RAISE EXCEPTION 'Unknown approval action'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.client_approval_command(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.client_approval_command(text,jsonb) TO authenticated,service_role;