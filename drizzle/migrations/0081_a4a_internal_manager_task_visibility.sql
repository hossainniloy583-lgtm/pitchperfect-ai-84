DO $portal$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.client_portal_command(text,jsonb)'::regprocedure) INTO definition;
 definition:=replace(definition,'SELECT id INTO listid FROM public.task_lists WHERE space_id=s AND archived_at IS NULL ORDER BY created_at LIMIT 1;','SELECT EXISTS(SELECT 1 FROM public.client_approval_settings WHERE org_id=o AND space_id=s AND (CASE WHEN _data->>''kind''=''leads'' THEN ''leads'' ELSE ''outreach'' END)=ANY(manager_review_for)) INTO required; SELECT id INTO listid FROM public.task_lists WHERE space_id=s AND archived_at IS NULL ORDER BY created_at LIMIT 1;');
 definition:=replace(definition,'VALUES(o,s,listid,statusid,''Client approval: ''||CASE WHEN _data->>''kind''=''leads'' THEN ''Lead list'' ELSE ''Outreach drafts'' END,u,true)','VALUES(o,s,listid,statusid,''Client approval: ''||CASE WHEN _data->>''kind''=''leads'' THEN ''Lead list'' ELSE ''Outreach drafts'' END,u,NOT required)');
 definition:=replace(definition,'SELECT EXISTS(SELECT 1 FROM public.client_approval_settings WHERE org_id=o AND space_id=s AND (CASE WHEN _data->>''kind''=''leads'' THEN ''leads'' ELSE ''outreach'' END)=ANY(manager_review_for)) INTO required; INSERT INTO public.client_share_requests','INSERT INTO public.client_share_requests');
 EXECUTE definition;
END $portal$;
CREATE OR REPLACE FUNCTION public.client_approval_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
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
      IF decision='approved' THEN UPDATE public.tasks SET client_visible=true WHERE id=r.review_task_id;
      ELSE UPDATE public.client_share_items SET decision='rejected',decided_by=u,decided_at=now() WHERE request_id=r.id AND decision='pending'; END IF;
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