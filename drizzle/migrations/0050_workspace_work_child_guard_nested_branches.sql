CREATE OR REPLACE FUNCTION public.work_child_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE t public.tasks;
BEGIN
  SELECT * INTO t FROM public.tasks WHERE id=NEW.task_id;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Task not found'; END IF;
  IF TG_TABLE_NAME IN ('task_comments','task_attachments') THEN
    IF NEW.org_id<>t.org_id THEN RAISE EXCEPTION 'Cross-org child denied'; END IF;
  END IF;
  IF TG_TABLE_NAME IN ('task_assignees','task_watchers') THEN
    IF NOT public.work_person_access(t.org_id,t.space_id,NEW.user_id,TG_TABLE_NAME='task_watchers') THEN RAISE EXCEPTION 'Person must have space access; guests cannot be assigned'; END IF;
  END IF;
  IF TG_TABLE_NAME='task_comments' THEN
    NEW.body:=trim(regexp_replace(regexp_replace(NEW.body,'<[^>]*>','','g'),'[\x01-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]','','g'));
    IF EXISTS(SELECT 1 FROM unnest(NEW.mentions) u WHERE NOT public.work_person_access(t.org_id,t.space_id,u,true)) THEN RAISE EXCEPTION 'Mentions need space access'; END IF;
    IF EXISTS(SELECT 1 FROM public.members WHERE org_id=t.org_id AND user_id=NEW.author_id AND role='guest') THEN NEW.internal:=false; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.work_child_guard() FROM PUBLIC,anon,authenticated;