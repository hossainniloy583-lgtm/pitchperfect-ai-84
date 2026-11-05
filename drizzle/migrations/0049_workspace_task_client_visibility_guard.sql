CREATE FUNCTION public.work_client_visible_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF auth.uid() IS NOT NULL AND ((TG_OP='INSERT' AND NEW.client_visible) OR (TG_OP='UPDATE' AND NEW.client_visible IS DISTINCT FROM OLD.client_visible))
    AND coalesce(public.workspace_role(NEW.org_id),'') NOT IN ('owner','admin','manager') THEN
  RAISE EXCEPTION 'Manager permission required to change client visibility';
 END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.work_client_visible_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER work_client_visible_validate BEFORE INSERT OR UPDATE OF client_visible ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.work_client_visible_guard();
CREATE FUNCTION public.work_client_visible_log() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF NEW.client_visible IS DISTINCT FROM OLD.client_visible THEN
  INSERT INTO public.task_activity(task_id,actor_id,kind,"from","to") VALUES(NEW.id,auth.uid(),'client_visible',to_jsonb(OLD.client_visible),to_jsonb(NEW.client_visible));
 END IF; RETURN NULL; END $$;
REVOKE ALL ON FUNCTION public.work_client_visible_log() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER work_client_visible_activity AFTER UPDATE OF client_visible ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.work_client_visible_log();