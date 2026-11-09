-- Knowledge polish: direct team-library sources (owner/admin), member source suggestions reviewed before processing,
-- and task-agent knowledge receipts. Additive only.

-- 1. Team sources can wait for review. Proposed/rejected are org-only states; the pending payload (website addresses,
--    or a text snapshot captured when the member suggested it) is cleared once the source is processed or rejected.
ALTER TABLE public.knowledge_sources DROP CONSTRAINT IF EXISTS knowledge_sources_status_check;
ALTER TABLE public.knowledge_sources ADD CONSTRAINT knowledge_sources_status_check
  CHECK (status IN ('processing', 'ready', 'failed', 'proposed', 'rejected') AND (status NOT IN ('proposed', 'rejected') OR org_id IS NOT NULL));
ALTER TABLE public.knowledge_sources ADD COLUMN IF NOT EXISTS pending jsonb;
ALTER TABLE public.knowledge_sources DROP CONSTRAINT IF EXISTS knowledge_sources_pending_chk;
ALTER TABLE public.knowledge_sources ADD CONSTRAINT knowledge_sources_pending_chk
  CHECK (pending IS NULL OR (org_id IS NOT NULL AND jsonb_typeof(pending) = 'object' AND pg_column_size(pending) <= 220000));
ALTER TABLE public.knowledge_sources ADD COLUMN IF NOT EXISTS reviewed_by uuid;
CREATE INDEX IF NOT EXISTS knowledge_sources_org_proposed_idx ON public.knowledge_sources(org_id, created_at DESC) WHERE status = 'proposed' AND deleted_at IS NULL;

-- 2. Atomic org quota check + insert (per-org advisory lock). Service-only; callers check the role first.
CREATE OR REPLACE FUNCTION public.knowledge_reserve_org_source(_org uuid, _space uuid, _actor uuid, _kind text, _title text, _bytes bigint, _url text, _mime text, _status text, _pending jsonb, _max_sources integer, _max_bytes bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer; total bigint; sid uuid;
BEGIN
  IF _org IS NULL OR _status NOT IN ('processing', 'proposed') THEN RAISE EXCEPTION 'bad_request'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('knowledge_org_quota:' || _org::text));
  IF _space IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.spaces sp WHERE sp.id = _space AND sp.org_id = _org) THEN
    RAISE EXCEPTION 'space_not_found';
  END IF;
  SELECT count(*), coalesce(sum(s.bytes), 0) INTO n, total FROM public.knowledge_sources s WHERE s.org_id = _org AND s.deleted_at IS NULL;
  IF n >= _max_sources THEN RAISE EXCEPTION 'source_quota'; END IF;
  IF total + greatest(_bytes, 0) > _max_bytes THEN RAISE EXCEPTION 'storage_quota'; END IF;
  INSERT INTO public.knowledge_sources(user_id, org_id, space_id, kind, title, bytes, url, mime, status, pending, created_by)
  VALUES (NULL, _org, _space, _kind, left(_title, 200), greatest(_bytes, 0), _url, _mime, _status, _pending, _actor) RETURNING id INTO sid;
  RETURN sid;
END $$;
REVOKE ALL ON FUNCTION public.knowledge_reserve_org_source(uuid, uuid, uuid, text, text, bigint, text, text, text, jsonb, integer, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.knowledge_reserve_org_source(uuid, uuid, uuid, text, text, bigint, text, text, text, jsonb, integer, bigint) TO service_role;

-- 3. A proposed (or rejected) source is visible only to owners/admins and the member who suggested it; same for its file.
DROP POLICY IF EXISTS "Org members read org sources" ON public.knowledge_sources;
CREATE POLICY "Org members read org sources" ON public.knowledge_sources FOR SELECT TO authenticated
  USING (org_id IS NOT NULL AND public.org_knowledge_readable(org_id, space_id)
         AND (deleted_at IS NULL OR public.org_knowledge_admin(org_id))
         AND (status NOT IN ('proposed', 'rejected') OR public.org_knowledge_admin(org_id) OR created_by = auth.uid()));

CREATE OR REPLACE FUNCTION public.org_knowledge_file_readable(_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.knowledge_sources s
    WHERE s.org_id IS NOT NULL AND s.deleted_at IS NULL AND s.file_path = _name
      AND _name = 'org/' || s.org_id::text || '/' || s.id::text
      AND public.org_knowledge_readable(s.org_id, s.space_id)
      AND (s.status NOT IN ('proposed', 'rejected') OR public.org_knowledge_admin(s.org_id) OR s.created_by = auth.uid())
  )
$$;
REVOKE ALL ON FUNCTION public.org_knowledge_file_readable(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_knowledge_file_readable(text) TO authenticated, service_role;

-- 4. Task-agent comments carry the knowledge they used (citation ids only).
ALTER TABLE public.task_comments ADD COLUMN IF NOT EXISTS used_knowledge text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.task_comments DROP CONSTRAINT IF EXISTS task_comments_used_knowledge_chk;
ALTER TABLE public.task_comments ADD CONSTRAINT task_comments_used_knowledge_chk CHECK (public.knowledge_ids_valid(used_knowledge) AND (agent_id IS NOT NULL OR used_knowledge = '{}'::text[]));

ALTER TABLE public.knowledge_uses DROP CONSTRAINT IF EXISTS knowledge_uses_output_kind_check;
ALTER TABLE public.knowledge_uses ADD CONSTRAINT knowledge_uses_output_kind_check
  CHECK (output_kind IN ('analysis', 'outreach', 'agent_message', 'agent_artifact', 'chat_reply', 'brief', 'task_comment'));

-- Same runner-only function as before; the comment action now also stores usedKnowledge ids (validated by the CHECK).
CREATE OR REPLACE FUNCTION public.agent_task_command(_assignment uuid, _action text, _data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.task_agent_assignees; t public.tasks; st public.task_statuses; item uuid; used text[];
BEGIN
  SELECT * INTO a FROM public.task_agent_assignees WHERE id=_assignment FOR UPDATE;
  IF a.id IS NULL OR a.status<>'running' THEN RAISE EXCEPTION 'Agent run is not active'; END IF;
  SELECT * INTO t FROM public.tasks WHERE id=a.task_id FOR UPDATE;
  IF t.id IS NULL OR t.org_id<>a.org_id OR t.space_id<>a.space_id THEN RAISE EXCEPTION 'Cross-org agent access denied'; END IF;
  IF t.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Archived tasks are read-only'; END IF;
  IF NOT public.work_person_access(t.org_id,t.space_id,a.assigned_by,false) THEN RAISE EXCEPTION 'Assigner no longer has access'; END IF;
  IF _action='comment' THEN
    used := coalesce(ARRAY(SELECT DISTINCT x FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_data->'usedKnowledge')='array' THEN _data->'usedKnowledge' ELSE '[]'::jsonb END) AS x), '{}'::text[]);
    INSERT INTO public.task_comments(task_id,org_id,author_id,body,internal,agent_id,used_knowledge) VALUES(t.id,t.org_id,a.assigned_by,left(coalesce(_data->>'body',''),8000),true,a.agent_id,used) RETURNING id INTO item;
  ELSIF _action='checklist' THEN
    UPDATE public.task_checklist_items SET done=true WHERE id=nullif(_data->>'itemId','')::uuid AND task_id=t.id RETURNING id INTO item;
    IF item IS NULL THEN RAISE EXCEPTION 'Checklist item not on this task'; END IF;
  ELSIF _action='status' THEN
    SELECT * INTO st FROM public.task_statuses WHERE id=nullif(_data->>'statusId','')::uuid;
    IF st.id IS NULL OR st.space_id<>t.space_id OR st.org_id<>t.org_id THEN RAISE EXCEPTION 'Status scope denied'; END IF;
    IF st.category='done' THEN RAISE EXCEPTION 'Moving to done needs human approval'; END IF;
    UPDATE public.tasks SET status_id=st.id WHERE id=t.id;
    item:=st.id;
  ELSE
    RAISE EXCEPTION 'Unknown agent action';
  END IF;
  INSERT INTO public.task_activity(task_id,actor_id,kind,"to") VALUES(t.id,a.assigned_by,'agent_'||_action,jsonb_build_object('agent',a.agent_id));
  RETURN jsonb_build_object('id',item);
END $$;
REVOKE ALL ON FUNCTION public.agent_task_command(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_task_command(uuid,text,jsonb) TO service_role;
