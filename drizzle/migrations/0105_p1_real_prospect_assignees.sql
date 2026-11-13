-- Prospects P1 item 3: real scoped assignees, legacy owner-label backfill and atomic round-robin assignment.
UPDATE public.prospects SET assignee_id = user_id WHERE org_id IS NULL AND assignee_id IS NULL;
INSERT INTO public.prospect_notes (user_id,org_id,space_id,prospect_id,content)
SELECT user_id,org_id,space_id,id,'Previous owner: ' || btrim(owner_label) FROM public.prospects
WHERE owner_label IS NOT NULL AND btrim(owner_label) <> ''
  AND NOT EXISTS (SELECT 1 FROM public.prospect_notes n WHERE n.prospect_id = prospects.id AND n.content = 'Previous owner: ' || btrim(prospects.owner_label));
COMMENT ON COLUMN public.prospects.owner_label IS 'DEPRECATED: free-text owner values were copied to prospect notes; use assignee_id.';

CREATE OR REPLACE FUNCTION public.prospect_assignee_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.org_id IS NULL THEN
    IF NEW.assignee_id IS NOT NULL AND NEW.assignee_id <> NEW.user_id THEN RAISE EXCEPTION 'Personal prospects stay assigned to their owner' USING ERRCODE = '42501'; END IF;
    NEW.assignee_id := NEW.user_id;
  ELSIF NEW.assignee_id IS NOT NULL AND NOT public.work_person_access(NEW.org_id,NEW.space_id,NEW.assignee_id,false) THEN
    RAISE EXCEPTION 'Assignee must be staff with access to this client' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.prospect_assignee_guard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS prospect_assignee_guard ON public.prospects;
CREATE TRIGGER prospect_assignee_guard BEFORE INSERT OR UPDATE OF assignee_id,user_id,org_id,space_id ON public.prospects
FOR EACH ROW EXECUTE FUNCTION public.prospect_assignee_guard();

CREATE OR REPLACE FUNCTION public.inbox_user_can_read(_user uuid,_type text,_id uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE tid uuid;
BEGIN
 IF _user IS NULL OR _id IS NULL THEN RETURN false; END IF;
 IF _type='message' THEN
  RETURN EXISTS(SELECT 1 FROM public.messages mm JOIN public.channels c ON c.id=mm.channel_id JOIN public.members m ON m.org_id=c.org_id AND m.user_id=_user
   WHERE mm.id=_id AND mm.deleted_at IS NULL AND (m.role<>'guest' OR public.chat_guest_space(c.org_id,c.space_id,_user))
   AND ((c.kind='public' AND m.role<>'guest') OR EXISTS (SELECT 1 FROM public.channel_members cm WHERE cm.channel_id=c.id AND cm.user_id=_user)));
 END IF;
 IF _type='task_comment' THEN
  SELECT tc.task_id INTO tid FROM public.task_comments tc JOIN public.members m ON m.org_id=tc.org_id AND m.user_id=_user
   WHERE tc.id=_id AND tc.deleted_at IS NULL AND (NOT tc.internal OR m.role<>'guest');
  IF tid IS NULL THEN RETURN false; END IF;
  _type:='task'; _id:=tid;
 END IF;
 IF _type='task' THEN
  RETURN EXISTS(SELECT 1 FROM public.tasks t JOIN public.members m ON m.org_id=t.org_id AND m.user_id=_user
   WHERE t.id=_id AND public.work_person_access(t.org_id,t.space_id,_user,true)
   AND (m.role<>'guest' OR (t.client_visible AND (t.parent_id IS NULL OR EXISTS (SELECT 1 FROM public.tasks p WHERE p.id=t.parent_id AND p.client_visible)))));
 END IF;
 IF _type='doc' THEN
  RETURN EXISTS(SELECT 1 FROM public.space_docs d JOIN public.members m ON m.org_id=d.org_id AND m.user_id=_user
    WHERE d.id=_id AND public.work_person_access(d.org_id,d.space_id,_user,true) AND (m.role<>'guest' OR public.doc_chain_visible(d.id)));
 END IF;
 IF _type='prospect' THEN
  RETURN EXISTS(SELECT 1 FROM public.prospects p JOIN public.members m ON m.org_id=p.org_id AND m.user_id=_user
    WHERE p.id=_id AND p.org_id IS NOT NULL AND m.role<>'guest' AND public.work_person_access(p.org_id,p.space_id,_user,false));
 END IF;
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.inbox_user_can_read(uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inbox_user_can_read(uuid,text,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.prospect_assign_command(_ids uuid[],_org uuid,_space uuid,_assignees uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); p record; target uuid; changed integer:=0; idx integer:=0; expected integer; chosen integer:=coalesce(cardinality(_assignees),0);
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
 IF coalesce(cardinality(_ids),0)<1 OR cardinality(_ids)>500 THEN RAISE EXCEPTION 'Assign between 1 and 500 prospects' USING ERRCODE='22023'; END IF;
 IF chosen>20 THEN RAISE EXCEPTION 'Choose at most 20 staff' USING ERRCODE='22023'; END IF;
 SELECT count(DISTINCT x) INTO expected FROM unnest(_ids) x;
 IF _org IS NULL AND _space IS NULL THEN
   IF chosen>1 OR (chosen=1 AND _assignees[1]<>uid) THEN RAISE EXCEPTION 'Personal prospects stay assigned to you' USING ERRCODE='42501'; END IF;
   IF (SELECT count(*) FROM public.prospects WHERE id=ANY(_ids) AND user_id=uid AND org_id IS NULL)<>expected THEN RAISE EXCEPTION 'Every prospect must be in your Personal account' USING ERRCODE='42501'; END IF;
 ELSIF _org IS NOT NULL AND _space IS NOT NULL AND public.rover_scope_role(_org,_space) IN ('owner','admin','manager','member') THEN
   IF (SELECT count(*) FROM public.prospects WHERE id=ANY(_ids) AND org_id=_org AND space_id=_space)<>expected THEN RAISE EXCEPTION 'Every prospect must be in this client account' USING ERRCODE='42501'; END IF;
   IF EXISTS(SELECT 1 FROM unnest(_assignees) x WHERE NOT public.work_person_access(_org,_space,x,false)) THEN RAISE EXCEPTION 'Every assignee must be staff with access to this client' USING ERRCODE='42501'; END IF;
 ELSE RAISE EXCEPTION 'You do not have access to that account' USING ERRCODE='42501'; END IF;
 FOR p IN SELECT id,assignee_id FROM public.prospects WHERE id=ANY(_ids) ORDER BY id FOR UPDATE LOOP
   target := CASE WHEN _org IS NULL THEN uid WHEN chosen=0 THEN NULL ELSE _assignees[(idx % chosen)+1] END;
   IF p.assignee_id IS DISTINCT FROM target THEN
     UPDATE public.prospects SET assignee_id=target WHERE id=p.id;
     INSERT INTO public.prospect_activities(user_id,org_id,space_id,prospect_id,kind,detail) VALUES(uid,_org,_space,p.id,'assignment','Assignee updated');
     changed:=changed+1;
     IF target IS NOT NULL AND _org IS NOT NULL THEN PERFORM public.inbox_notify(_org,target,'prospect_assigned','prospect',p.id,uid,_space,'prospect-assigned:'||p.id::text||':'||target::text); END IF;
   END IF;
   idx:=idx+1;
 END LOOP;
 RETURN jsonb_build_object('assigned',changed,'examined',idx);
END $$;
REVOKE ALL ON FUNCTION public.prospect_assign_command(uuid[],uuid,uuid,uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.prospect_assign_command(uuid[],uuid,uuid,uuid[]) TO authenticated,service_role;
