-- Phase 4a: Rover inside the workspace.
-- Reuses the Rover Teams guardrails (agent_missions/agent_tasks/agent_action_approvals/agent_traces).
-- New tables: client SELECT only (RLS-scoped), all writes through service-role server code or
-- SECURITY DEFINER RPCs. No message, comment or prompt bodies are stored in runs or audit rows.

-- Audit context for workspace runs on the existing Teams trace log (ids only).
ALTER TABLE public.agent_traces ADD COLUMN IF NOT EXISTS org_id uuid;
ALTER TABLE public.agent_traces ADD COLUMN IF NOT EXISTS channel_id uuid;
ALTER TABLE public.agent_traces ADD COLUMN IF NOT EXISTS message_id uuid;
ALTER TABLE public.agent_traces ADD COLUMN IF NOT EXISTS work_task_id uuid;

-- Agent-authored task comments: the accountable human assigner stays in author_id, the agent in agent_id.
ALTER TABLE public.task_comments ADD COLUMN IF NOT EXISTS agent_id text;

-- 1. @Rover chat runs (one row per summon; ids and states only).
CREATE TABLE IF NOT EXISTS public.workspace_agent_runs(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  channel_id uuid NOT NULL,
  root_message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  trigger_message_id uuid NOT NULL UNIQUE REFERENCES public.messages(id) ON DELETE CASCADE,
  summoner_id uuid NOT NULL,
  intent text NOT NULL,
  action text NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','waiting_approval','approved','rejected','blocked','failed')),
  outcome text,
  mission_id uuid REFERENCES public.agent_missions(id) ON DELETE SET NULL,
  agent_task_id uuid REFERENCES public.agent_tasks(id) ON DELETE SET NULL,
  approval_id uuid REFERENCES public.agent_action_approvals(id) ON DELETE SET NULL,
  reply_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  result_task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL,
  result_doc_id uuid REFERENCES public.space_docs(id) ON DELETE SET NULL,
  ai_steps integer NOT NULL DEFAULT 0,
  tokens_in integer,
  tokens_out integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  FOREIGN KEY (channel_id, org_id) REFERENCES public.channels(id, org_id) ON DELETE CASCADE
);
-- At most one active Rover run per thread.
CREATE UNIQUE INDEX IF NOT EXISTS workspace_agent_runs_one_active ON public.workspace_agent_runs(root_message_id) WHERE status='running';
CREATE INDEX IF NOT EXISTS workspace_agent_runs_channel ON public.workspace_agent_runs(channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS workspace_agent_runs_org ON public.workspace_agent_runs(org_id, created_at DESC);

REVOKE ALL ON public.workspace_agent_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.workspace_agent_runs TO authenticated;
GRANT ALL ON public.workspace_agent_runs TO service_role;
ALTER TABLE public.workspace_agent_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_agent_runs_channel_read ON public.workspace_agent_runs;
CREATE POLICY workspace_agent_runs_channel_read ON public.workspace_agent_runs FOR SELECT TO authenticated USING (public.channel_access(channel_id));

-- Body-free realtime: channel readers get the same id-free chat notice used by messages.
CREATE OR REPLACE FUNCTION public.workspace_agent_run_notice() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE target uuid;
BEGIN
  FOR target IN SELECT m.user_id FROM public.channels c JOIN public.members m ON m.org_id=c.org_id WHERE c.id=NEW.channel_id AND (m.role<>'guest' OR public.chat_guest_space(c.org_id,c.space_id,m.user_id)) AND ((c.kind='public' AND m.role<>'guest') OR EXISTS(SELECT 1 FROM public.channel_members cm WHERE cm.channel_id=c.id AND cm.user_id=m.user_id)) LOOP
    PERFORM realtime.send('{}'::jsonb,'chat_changed','workspace-chat:'||target::text,true);
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.workspace_agent_run_notice() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS workspace_agent_runs_notice ON public.workspace_agent_runs;
CREATE TRIGGER workspace_agent_runs_notice AFTER INSERT OR UPDATE ON public.workspace_agent_runs FOR EACH ROW EXECUTE FUNCTION public.workspace_agent_run_notice();

-- 2. Agents as task assignees (separate from human task_assignees; My Work stays humans-only).
CREATE TABLE IF NOT EXISTS public.task_agent_assignees(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  space_id uuid NOT NULL,
  agent_id text NOT NULL CHECK (agent_id IN ('scout','researcher','strategist','writer','manager','verifier')),
  assigned_by uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','waiting_approval','idle','failed')),
  mission_id uuid REFERENCES public.agent_missions(id) ON DELETE SET NULL,
  agent_task_id uuid REFERENCES public.agent_tasks(id) ON DELETE SET NULL,
  approval_id uuid REFERENCES public.agent_action_approvals(id) ON DELETE SET NULL,
  pending_status_id uuid REFERENCES public.task_statuses(id) ON DELETE SET NULL,
  claim_expires_at timestamptz,
  last_run_at timestamptz,
  runs integer NOT NULL DEFAULT 0,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(task_id, agent_id)
);
CREATE INDEX IF NOT EXISTS task_agent_assignees_queue ON public.task_agent_assignees(status, created_at);

REVOKE ALL ON public.task_agent_assignees FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.task_agent_assignees TO authenticated;
GRANT ALL ON public.task_agent_assignees TO service_role;
ALTER TABLE public.task_agent_assignees ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS task_agent_assignees_member_read ON public.task_agent_assignees;
CREATE POLICY task_agent_assignees_member_read ON public.task_agent_assignees FOR SELECT TO authenticated USING (public.task_access(task_id) AND public.workspace_role(org_id) IS DISTINCT FROM 'guest');

-- Cross-org guard: an assignment always matches its task's org and space, and the assigner must be a non-guest with space access.
CREATE OR REPLACE FUNCTION public.agent_assignee_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE t public.tasks;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.task_id<>OLD.task_id OR NEW.org_id<>OLD.org_id OR NEW.space_id<>OLD.space_id OR NEW.agent_id<>OLD.agent_id OR NEW.assigned_by<>OLD.assigned_by) THEN
    RAISE EXCEPTION 'Agent assignment scope is immutable';
  END IF;
  SELECT * INTO t FROM public.tasks WHERE id=NEW.task_id;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Task not found'; END IF;
  IF NEW.org_id<>t.org_id OR NEW.space_id<>t.space_id THEN RAISE EXCEPTION 'Cross-org agent assignment denied'; END IF;
  IF TG_OP='INSERT' AND NOT public.work_person_access(t.org_id,t.space_id,NEW.assigned_by,false) THEN RAISE EXCEPTION 'Assigner needs member access to this space'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.agent_assignee_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS agent_assignee_validate ON public.task_agent_assignees;
CREATE TRIGGER agent_assignee_validate BEFORE INSERT OR UPDATE ON public.task_agent_assignees FOR EACH ROW EXECUTE FUNCTION public.agent_assignee_guard();
DROP TRIGGER IF EXISTS work_notice ON public.task_agent_assignees;
CREATE TRIGGER work_notice AFTER INSERT OR DELETE OR UPDATE ON public.task_agent_assignees FOR EACH ROW EXECUTE FUNCTION public.work_change_notice();

-- Agent comments are always internal, only the runner can write them, and nobody can rewrite them.
-- Named to fire after work_comment_guard so nothing later can flip internal back.
CREATE OR REPLACE FUNCTION public.work_comment_agent_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.agent_id IS NOT NULL THEN
      IF auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'Agent comments are written by the agent runner only'; END IF;
      NEW.internal:=true;
    END IF;
  ELSE
    IF NEW.agent_id IS DISTINCT FROM OLD.agent_id THEN RAISE EXCEPTION 'Comment author cannot change'; END IF;
    IF OLD.agent_id IS NOT NULL THEN
      NEW.internal:=true;
      IF NEW.deleted_at IS NULL AND NEW.body IS DISTINCT FROM OLD.body THEN RAISE EXCEPTION 'Agent comments cannot be edited'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.work_comment_agent_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS work_comment_internal_agent ON public.task_comments;
CREATE TRIGGER work_comment_internal_agent BEFORE INSERT OR UPDATE ON public.task_comments FOR EACH ROW EXECUTE FUNCTION public.work_comment_agent_guard();

-- Member-facing agent assignment commands (assign / unassign / approve or reject a Done move / run again).
CREATE OR REPLACE FUNCTION public.agent_assign_command(_action text, _data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); t public.tasks; a public.task_agent_assignees; st public.task_statuses; r text; ag text:=_data->>'agentId';
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _action IN ('approve_done','reject_done','rerun') THEN
    SELECT * INTO a FROM public.task_agent_assignees WHERE id=nullif(_data->>'assignmentId','')::uuid FOR UPDATE;
    IF a.id IS NULL THEN RAISE EXCEPTION 'Agent assignment not found'; END IF;
    SELECT * INTO t FROM public.tasks WHERE id=a.task_id FOR UPDATE;
  ELSE
    SELECT * INTO t FROM public.tasks WHERE id=nullif(_data->>'taskId','')::uuid FOR UPDATE;
  END IF;
  IF t.id IS NULL OR NOT public.task_access(t.id) THEN RAISE EXCEPTION 'Task access denied'; END IF;
  r:=public.workspace_role(t.org_id);
  IF r IS NULL OR r='guest' THEN RAISE EXCEPTION 'Guests cannot assign agents'; END IF;
  IF t.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Archived tasks are read-only'; END IF;
  IF NOT coalesce((public.consume_rate_limit(u::text,'work_write',60,60)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Work rate limit exceeded'; END IF;
  IF _action='assign' THEN
    IF ag IS NULL OR ag NOT IN ('scout','researcher','strategist','writer','manager','verifier') THEN RAISE EXCEPTION 'Unknown agent'; END IF;
    INSERT INTO public.task_agent_assignees(task_id,org_id,space_id,agent_id,assigned_by) VALUES(t.id,t.org_id,t.space_id,ag,u) ON CONFLICT(task_id,agent_id) DO NOTHING RETURNING * INTO a;
    IF a.id IS NOT NULL THEN INSERT INTO public.task_activity(task_id,actor_id,kind,"to") VALUES(t.id,u,'agent_assigned',jsonb_build_object('agent',ag)); END IF;
  ELSIF _action='unassign' THEN
    DELETE FROM public.task_agent_assignees WHERE task_id=t.id AND agent_id=ag RETURNING * INTO a;
    IF a.id IS NOT NULL THEN
      -- Unassigning cancels any pending run or approval.
      IF a.approval_id IS NOT NULL THEN UPDATE public.agent_action_approvals SET status='rejected' WHERE id=a.approval_id AND status='pending'; END IF;
      IF a.agent_task_id IS NOT NULL THEN UPDATE public.agent_tasks SET status='cancelled' WHERE id=a.agent_task_id AND status IN ('queued','running','waiting_approval'); END IF;
      INSERT INTO public.task_activity(task_id,actor_id,kind,"to") VALUES(t.id,u,'agent_unassigned',jsonb_build_object('agent',ag));
    END IF;
  ELSIF _action IN ('approve_done','reject_done') THEN
    IF a.status<>'waiting_approval' OR a.pending_status_id IS NULL THEN RAISE EXCEPTION 'Nothing is waiting for approval'; END IF;
    IF u<>a.assigned_by AND r NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Only the assigner or a manager can approve'; END IF;
    IF _action='approve_done' THEN
      SELECT * INTO st FROM public.task_statuses WHERE id=a.pending_status_id AND space_id=t.space_id AND org_id=t.org_id;
      IF st.id IS NULL THEN RAISE EXCEPTION 'Status scope denied'; END IF;
      UPDATE public.tasks SET status_id=st.id WHERE id=t.id;
      IF a.approval_id IS NOT NULL THEN UPDATE public.agent_action_approvals SET status='consumed' WHERE id=a.approval_id AND status IN ('pending','approved'); END IF;
    ELSE
      IF a.approval_id IS NOT NULL THEN UPDATE public.agent_action_approvals SET status='rejected' WHERE id=a.approval_id AND status='pending'; END IF;
    END IF;
    UPDATE public.task_agent_assignees SET status='idle', pending_status_id=NULL, approval_id=NULL WHERE id=a.id;
    INSERT INTO public.task_activity(task_id,actor_id,kind,"to") VALUES(t.id,u,CASE WHEN _action='approve_done' THEN 'agent_done_approved' ELSE 'agent_done_rejected' END,jsonb_build_object('agent',a.agent_id));
  ELSIF _action='rerun' THEN
    IF a.status IN ('running','waiting_approval','queued') THEN RAISE EXCEPTION 'The agent is already busy with this task'; END IF;
    UPDATE public.task_agent_assignees SET status='queued', error_code=NULL WHERE id=a.id;
  ELSE
    RAISE EXCEPTION 'Unknown agent command';
  END IF;
  RETURN jsonb_build_object('ok',true,'id',a.id);
END $$;
REVOKE ALL ON FUNCTION public.agent_assign_command(text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agent_assign_command(text,jsonb) TO authenticated, service_role;

-- Runner-only agent writes, scoped to the assignment's own task and re-checked on every call.
CREATE OR REPLACE FUNCTION public.agent_task_command(_assignment uuid, _action text, _data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.task_agent_assignees; t public.tasks; st public.task_statuses; item uuid;
BEGIN
  SELECT * INTO a FROM public.task_agent_assignees WHERE id=_assignment FOR UPDATE;
  IF a.id IS NULL OR a.status<>'running' THEN RAISE EXCEPTION 'Agent run is not active'; END IF;
  SELECT * INTO t FROM public.tasks WHERE id=a.task_id FOR UPDATE;
  IF t.id IS NULL OR t.org_id<>a.org_id OR t.space_id<>a.space_id THEN RAISE EXCEPTION 'Cross-org agent access denied'; END IF;
  IF t.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Archived tasks are read-only'; END IF;
  IF NOT public.work_person_access(t.org_id,t.space_id,a.assigned_by,false) THEN RAISE EXCEPTION 'Assigner no longer has access'; END IF;
  IF _action='comment' THEN
    INSERT INTO public.task_comments(task_id,org_id,author_id,body,internal,agent_id) VALUES(t.id,t.org_id,a.assigned_by,left(coalesce(_data->>'body',''),8000),true,a.agent_id) RETURNING id INTO item;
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
