-- Rover Agency A1b: client-scope reads for child tables, scoped routines, org-level Verifier rulebook.

-- 1. Staff check for org-level config (owner/admin/manager/member; never guests).
CREATE OR REPLACE FUNCTION public.rover_org_staff(_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _org IS NOT NULL AND coalesce(public.workspace_role(_org), '') IN ('owner','admin','manager','member')
$$;
REVOKE ALL ON FUNCTION public.rover_org_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rover_org_staff(uuid) TO authenticated, service_role;

-- 2. Child tables without their own scope columns: staff read client children through the parent's client policy
--    (the sub-select runs under the caller's RLS, so only readable client parents qualify).
CREATE POLICY verification_findings_client_read ON public.verification_findings FOR SELECT TO authenticated
  USING (verification_id IN (SELECT v.id FROM public.verifications v WHERE v.org_id IS NOT NULL));
CREATE POLICY proof_attachments_client_read ON public.proof_attachments FOR SELECT TO authenticated
  USING (verification_id IN (SELECT v.id FROM public.verifications v WHERE v.org_id IS NOT NULL));
CREATE POLICY agent_sources_client_read ON public.agent_sources FOR SELECT TO authenticated
  USING (mission_id IN (SELECT m.id FROM public.agent_missions m WHERE m.org_id IS NOT NULL));
CREATE POLICY agent_usage_events_client_read ON public.agent_usage_events FOR SELECT TO authenticated
  USING (mission_id IN (SELECT m.id FROM public.agent_missions m WHERE m.org_id IS NOT NULL));
CREATE POLICY agent_action_approvals_client_read ON public.agent_action_approvals FOR SELECT TO authenticated
  USING (mission_id IN (SELECT m.id FROM public.agent_missions m WHERE m.org_id IS NOT NULL));
CREATE POLICY agent_traces_client_read ON public.agent_traces FOR SELECT TO authenticated
  USING (mission_id IN (SELECT m.id FROM public.agent_missions m WHERE m.org_id IS NOT NULL));
CREATE POLICY lead_chat_messages_client_read ON public.lead_chat_messages FOR SELECT TO authenticated
  USING (chat_id IN (SELECT c.id FROM public.lead_chats c WHERE c.org_id IS NOT NULL));
-- The owner's direct-write policy only ever covers personal chats; client chat messages are server-written.
ALTER POLICY "own lead messages" ON public.lead_chat_messages
  USING (auth.uid() = user_id AND chat_id IN (SELECT c.id FROM public.lead_chats c WHERE c.org_id IS NULL))
  WITH CHECK (auth.uid() = user_id AND chat_id IN (SELECT c.id FROM public.lead_chats c WHERE c.org_id IS NULL));

-- 3. Routines run in the scope they were created in.
ALTER TABLE public.agent_routines ADD COLUMN IF NOT EXISTS org_id uuid, ADD COLUMN IF NOT EXISTS space_id uuid;
ALTER TABLE public.agent_routines ADD CONSTRAINT agent_routines_org_fk FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE RESTRICT;
ALTER TABLE public.agent_routines ADD CONSTRAINT agent_routines_space_fk FOREIGN KEY (org_id, space_id) REFERENCES public.spaces(org_id, id) ON DELETE RESTRICT;
ALTER TABLE public.agent_routines ADD CONSTRAINT agent_routines_scope_chk CHECK ((org_id IS NULL AND space_id IS NULL) OR (org_id IS NOT NULL AND space_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS agent_routines_scope_idx ON public.agent_routines (org_id, space_id) WHERE org_id IS NOT NULL;
ALTER POLICY routines_owner_read ON public.agent_routines USING (auth.uid() = user_id AND org_id IS NULL);
CREATE POLICY agent_routines_client_read ON public.agent_routines FOR SELECT TO authenticated
  USING (org_id IS NOT NULL AND public.rover_scope_readable(org_id, space_id));
CREATE POLICY routine_runs_client_read ON public.routine_runs FOR SELECT TO authenticated
  USING (routine_id IN (SELECT r.id FROM public.agent_routines r WHERE r.org_id IS NOT NULL));

-- 4. Org-level Verifier rulebook (applies to every client account of the org). Created on first use as a copy of
--    the org owner's personal rulebook. Read: org staff. Write: server only.
CREATE TABLE public.verifier_org_rulebooks (
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  version integer NOT NULL,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  copied_from uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, version)
);
CREATE TABLE public.verifier_org_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  kind text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  severity text NOT NULL DEFAULT 'warning',
  enabled boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifier_org_rules_org_idx ON public.verifier_org_rules (org_id, created_at);
REVOKE ALL ON public.verifier_org_rulebooks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.verifier_org_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.verifier_org_rulebooks TO authenticated;
GRANT SELECT ON public.verifier_org_rules TO authenticated;
GRANT ALL ON public.verifier_org_rulebooks TO service_role;
GRANT ALL ON public.verifier_org_rules TO service_role;
ALTER TABLE public.verifier_org_rulebooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verifier_org_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY verifier_org_rulebooks_staff_read ON public.verifier_org_rulebooks FOR SELECT TO authenticated USING (public.rover_org_staff(org_id));
CREATE POLICY verifier_org_rules_staff_read ON public.verifier_org_rules FOR SELECT TO authenticated USING (public.rover_org_staff(org_id));
