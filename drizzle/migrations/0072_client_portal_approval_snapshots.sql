CREATE TABLE public.client_share_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE, space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE, created_by uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('leads','drafts')), title text NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','invalidated')), shared_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), review_task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL);
REVOKE ALL ON public.client_share_requests FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.client_share_requests TO authenticated; GRANT ALL ON public.client_share_requests TO service_role; ALTER TABLE public.client_share_requests ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.portal_space_readable(_org uuid,_space uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.rover_scope_readable(_org,_space) OR (public.workspace_role(_org)='guest' AND public.workspace_access(_org,_space) AND EXISTS(SELECT 1 FROM public.spaces WHERE id=_space AND org_id=_org AND kind='client')); $$;
REVOKE ALL ON FUNCTION public.portal_space_readable(uuid,uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.portal_space_readable(uuid,uuid) TO authenticated,service_role;
CREATE POLICY snapshot_request_read ON public.client_share_requests FOR SELECT TO authenticated USING (public.rover_scope_readable(org_id,space_id) OR (shared_at IS NOT NULL AND public.portal_space_readable(org_id,space_id)));
CREATE TABLE public.client_share_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL REFERENCES public.client_share_requests(id) ON DELETE CASCADE,org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,source_id uuid NOT NULL,snapshot jsonb NOT NULL,body_hash text,decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','approved','rejected','invalidated')),decision_comment text,decided_by uuid,decided_at timestamptz,created_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON public.client_share_items FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.client_share_items TO authenticated; GRANT ALL ON public.client_share_items TO service_role; ALTER TABLE public.client_share_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY snapshot_item_read ON public.client_share_items FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.client_share_requests r WHERE r.id=request_id AND r.org_id=client_share_items.org_id AND r.space_id=client_share_items.space_id));
CREATE INDEX client_share_requests_scope_idx ON public.client_share_requests(org_id,space_id,shared_at DESC); CREATE INDEX client_share_items_source_idx ON public.client_share_items(source_id,request_id);
ALTER TABLE public.outreach_messages ADD COLUMN client_approval_hash text;
CREATE FUNCTION public.portal_request_status(_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ UPDATE public.client_share_requests SET status=CASE WHEN EXISTS(SELECT 1 FROM public.client_share_items WHERE request_id=_id AND decision='invalidated') THEN 'invalidated' WHEN EXISTS(SELECT 1 FROM public.client_share_items WHERE request_id=_id AND decision='pending') THEN 'pending' WHEN EXISTS(SELECT 1 FROM public.client_share_items WHERE request_id=_id AND decision='rejected') THEN 'rejected' ELSE 'approved' END WHERE id=_id; $$;
REVOKE ALL ON FUNCTION public.portal_request_status(uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.portal_request_status(uuid) TO service_role;
CREATE FUNCTION public.portal_draft_edit_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE rid uuid; BEGIN IF NEW.content IS DISTINCT FROM OLD.content OR NEW.channel IS DISTINCT FROM OLD.channel THEN NEW.client_approval_hash:=NULL; FOR rid IN UPDATE public.client_share_items SET decision='invalidated',decided_at=now() WHERE source_id=NEW.id AND body_hash IS NOT NULL AND decision<>'invalidated' RETURNING request_id LOOP PERFORM public.portal_request_status(rid); END LOOP; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.portal_draft_edit_guard() FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.portal_draft_edit_guard() TO service_role;
CREATE TRIGGER portal_draft_edit BEFORE UPDATE ON public.outreach_messages FOR EACH ROW EXECUTE FUNCTION public.portal_draft_edit_guard();
CREATE FUNCTION public.client_portal_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); o uuid; s uuid; r public.client_share_requests; i public.client_share_items; p public.prospects; d public.outreach_messages; v public.verifications; rid uuid; tid uuid; listid uuid; statusid uuid; sid uuid; person record; snap jsonb; h text; decision text:=_data->>'decision'; comment_text text:=btrim(coalesce(_data->>'comment','')); ids uuid[];
BEGIN IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
IF NOT coalesce((public.consume_rate_limit(u::text,'portal_write',30,60)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Portal rate limit exceeded'; END IF;
IF _action='share' THEN
 o:=(_data->>'orgId')::uuid; s:=(_data->>'spaceId')::uuid;
 IF public.rover_scope_role(o,s) IS NULL OR NOT EXISTS(SELECT 1 FROM public.spaces WHERE id=s AND org_id=o AND kind='client') THEN RAISE EXCEPTION 'Active client staff access required'; END IF;
 IF _data->>'kind' NOT IN ('leads','drafts') THEN RAISE EXCEPTION 'Invalid share kind'; END IF;
 SELECT array_agg(DISTINCT value::uuid) INTO ids FROM jsonb_array_elements_text(_data->'ids'); IF coalesce(cardinality(ids),0) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Select 1 to 500 items'; END IF;
 SELECT id INTO listid FROM public.task_lists WHERE space_id=s AND archived_at IS NULL ORDER BY created_at LIMIT 1;
 SELECT id INTO statusid FROM public.task_statuses WHERE space_id=s AND category='todo' LIMIT 1;
 INSERT INTO public.tasks(org_id,space_id,list_id,status_id,title,created_by,client_visible) VALUES(o,s,listid,statusid,'Client approval: '||CASE WHEN _data->>'kind'='leads' THEN 'Lead list' ELSE 'Outreach drafts' END,u,true) RETURNING id INTO tid;
 INSERT INTO public.client_share_requests(org_id,space_id,created_by,kind,title,shared_at,review_task_id) VALUES(o,s,u,_data->>'kind',CASE WHEN _data->>'kind'='leads' THEN 'Lead list' ELSE 'Outreach drafts' END,now(),tid) RETURNING id INTO rid;
 FOREACH sid IN ARRAY ids LOOP
  IF _data->>'kind'='leads' THEN
   SELECT * INTO p FROM public.prospects WHERE id=sid AND org_id=o AND space_id=s; IF p.id IS NULL THEN RAISE EXCEPTION 'Prospect not in this client'; END IF;
   snap:=jsonb_build_object('company',p.business_name,'website',p.website,'industry',p.industry,'location',concat_ws(', ',p.city,p.country),'fitScore',p.opportunity_score,'reason',split_part(coalesce(p.top_opportunity,''),E'\n',1)); h:=NULL;
  ELSE
   SELECT * INTO d FROM public.outreach_messages WHERE id=sid AND org_id=o AND space_id=s FOR UPDATE; IF d.id IS NULL THEN RAISE EXCEPTION 'Draft not in this client'; END IF;
   h:=encode(extensions.digest(convert_to(left(d.content,8000),'UTF8'),'sha256'),'hex');
   SELECT * INTO v FROM public.verifications WHERE source_kind='outreach_message' AND source_id=d.id AND org_id=o AND space_id=s AND status<>'superseded' ORDER BY version DESC LIMIT 1;
   IF v.id IS NULL OR v.body_hash<>h OR v.verdict NOT IN ('pass','pass_with_warnings') OR EXISTS(SELECT 1 FROM public.verification_findings WHERE verification_id=v.id AND severity='critical' AND resolved<>'fixed') THEN RAISE EXCEPTION 'Open Verifier Court: a current passing review with no critical findings is required'; END IF;
   snap:=jsonb_build_object('channel',d.channel,'subject',CASE WHEN d.content LIKE 'Subject:%' THEN split_part(d.content,E'\n',1) ELSE '' END,'body',d.content); 
  END IF;
  IF coalesce((_data->>'includeContacts')::boolean,false) THEN snap:=snap||jsonb_build_object('contacts',coalesce((SELECT jsonb_agg(jsonb_build_object('name',c.full_name,'email',c.email)) FROM public.contacts c WHERE c.org_id=o AND c.space_id=s AND c.prospect_id=CASE WHEN _data->>'kind'='leads' THEN p.id ELSE d.prospect_id END),'[]'::jsonb)); END IF;
  INSERT INTO public.client_share_items(request_id,org_id,space_id,source_id,snapshot,body_hash) VALUES(rid,o,s,sid,snap,h);
 END LOOP;
 FOR person IN SELECT m.user_id FROM public.members m JOIN public.space_members sm ON sm.org_id=m.org_id AND sm.user_id=m.user_id WHERE m.org_id=o AND sm.space_id=s AND m.role='guest' LOOP PERFORM public.inbox_notify(o,person.user_id,'task_status','task',tid,u,s,'client-share:'||rid::text); END LOOP;
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,' '::text::uuid,'');
 RETURN jsonb_build_object('id',rid);
ELSIF _action IN ('decide','approve_all') THEN
 IF _action='decide' THEN SELECT * INTO i FROM public.client_share_items WHERE id=(_data->>'itemId')::uuid; SELECT * INTO r FROM public.client_share_requests WHERE id=i.request_id FOR UPDATE; ELSE SELECT * INTO r FROM public.client_share_requests WHERE id=(_data->>'requestId')::uuid FOR UPDATE; decision:='approved'; END IF;
 IF r.id IS NULL OR r.shared_at IS NULL OR public.workspace_role(r.org_id)<>'guest' OR NOT public.portal_space_readable(r.org_id,r.space_id) OR EXISTS(SELECT 1 FROM public.spaces WHERE id=r.space_id AND archived_at IS NOT NULL) THEN RAISE EXCEPTION 'Guest access to this active shared request required'; END IF;
 IF decision NOT IN ('approved','rejected') OR length(comment_text)>2000 OR (decision='rejected' AND length(comment_text)=0) THEN RAISE EXCEPTION 'A comment is required on Reject'; END IF;
 FOR i IN SELECT * FROM public.client_share_items WHERE request_id=r.id AND decision='pending' AND (_action='approve_all' OR id=(_data->>'itemId')::uuid) FOR UPDATE LOOP
  IF i.body_hash IS NOT NULL THEN SELECT * INTO d FROM public.outreach_messages WHERE id=i.source_id AND org_id=r.org_id AND space_id=r.space_id FOR UPDATE;
   IF d.id IS NULL OR encode(extensions.digest(convert_to(left(d.content,8000),'UTF8'),'sha256'),'hex')<>i.body_hash THEN UPDATE public.client_share_items SET decision='invalidated' WHERE id=i.id; CONTINUE; END IF;
   UPDATE public.outreach_messages SET client_approval_hash=CASE WHEN decision='approved' THEN i.body_hash ELSE NULL END WHERE id=d.id;
  END IF;
  UPDATE public.client_share_items SET decision=client_portal_command.decision,decision_comment=NULLIF(comment_text,''),decided_by=u,decided_at=now() WHERE id=i.id;
  IF decision='rejected' AND r.review_task_id IS NOT NULL THEN INSERT INTO public.task_comments(task_id,org_id,space_id,author_id,body,internal) VALUES(r.review_task_id,r.org_id,r.space_id,u,comment_text,true); END IF;
 END LOOP;
 PERFORM public.portal_request_status(r.id);
 FOR person IN SELECT m.user_id FROM public.members m WHERE m.org_id=r.org_id AND m.role<>'guest' AND public.work_person_access(r.org_id,r.space_id,m.user_id,false) LOOP PERFORM public.inbox_notify(r.org_id,person.user_id,'task_status','task',r.review_task_id,u,r.space_id,'client-decision:'||r.id::text||':'||coalesce(_data->>'itemId','all')); END LOOP;
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(r.org_id,r.space_id,u,'Client approval decision recorded');
 RETURN jsonb_build_object('id',r.id);
END IF; RAISE EXCEPTION 'Unknown portal action'; END $$;
REVOKE ALL ON FUNCTION public.client_portal_command(text,jsonb) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.client_portal_command(text,jsonb) TO authenticated,service_role;