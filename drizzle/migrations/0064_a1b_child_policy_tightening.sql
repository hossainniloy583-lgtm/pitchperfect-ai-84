-- A1b: child-table read policies check the parent's scope explicitly instead of relying on subquery RLS.
-- Personal policies only cover children whose parent is personal and owned by the caller;
-- client policies require rover_scope_readable on the parent's org/space.

-- verification_findings
DROP POLICY IF EXISTS verification_findings_client_read ON public.verification_findings;
DROP POLICY IF EXISTS "Owners read verification findings" ON public.verification_findings;
CREATE POLICY "Owners read verification findings" ON public.verification_findings FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.verifications v WHERE v.id = verification_id AND v.org_id IS NULL AND v.user_id = auth.uid()));
CREATE POLICY verification_findings_client_read ON public.verification_findings FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.verifications v WHERE v.id = verification_id AND v.org_id IS NOT NULL AND public.rover_scope_readable(v.org_id, v.space_id)));

-- proof_attachments
DROP POLICY IF EXISTS proof_attachments_client_read ON public.proof_attachments;
DROP POLICY IF EXISTS "Owners read proof attachments" ON public.proof_attachments;
CREATE POLICY "Owners read proof attachments" ON public.proof_attachments FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.verifications v WHERE v.id = verification_id AND v.org_id IS NULL AND v.user_id = auth.uid()));
CREATE POLICY proof_attachments_client_read ON public.proof_attachments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.verifications v WHERE v.id = verification_id AND v.org_id IS NOT NULL AND public.rover_scope_readable(v.org_id, v.space_id)));

-- agent_sources
DROP POLICY IF EXISTS agent_sources_client_read ON public.agent_sources;
DROP POLICY IF EXISTS "read own sources" ON public.agent_sources;
CREATE POLICY "read own sources" ON public.agent_sources FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.agent_missions m WHERE m.id = mission_id AND m.org_id IS NULL AND m.user_id = auth.uid()));
CREATE POLICY agent_sources_client_read ON public.agent_sources FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.agent_missions m WHERE m.id = mission_id AND m.org_id IS NOT NULL AND public.rover_scope_readable(m.org_id, m.space_id)));

-- agent_usage_events
DROP POLICY IF EXISTS agent_usage_events_client_read ON public.agent_usage_events;
DROP POLICY IF EXISTS "read own agent usage" ON public.agent_usage_events;
CREATE POLICY "read own agent usage" ON public.agent_usage_events FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.agent_missions m WHERE m.id = mission_id AND m.org_id IS NULL AND m.user_id = auth.uid()));
CREATE POLICY agent_usage_events_client_read ON public.agent_usage_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.agent_missions m WHERE m.id = mission_id AND m.org_id IS NOT NULL AND public.rover_scope_readable(m.org_id, m.space_id)));

-- agent_action_approvals
DROP POLICY IF EXISTS agent_action_approvals_client_read ON public.agent_action_approvals;
DROP POLICY IF EXISTS approvals_owner_read ON public.agent_action_approvals;
CREATE POLICY approvals_owner_read ON public.agent_action_approvals FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.agent_missions m WHERE m.id = mission_id AND m.org_id IS NULL AND m.user_id = auth.uid()));
CREATE POLICY agent_action_approvals_client_read ON public.agent_action_approvals FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.agent_missions m WHERE m.id = mission_id AND m.org_id IS NOT NULL AND public.rover_scope_readable(m.org_id, m.space_id)));

-- agent_traces (mission_id is optional: workspace Rover traces have no mission and stay owner-readable)
DROP POLICY IF EXISTS agent_traces_client_read ON public.agent_traces;
DROP POLICY IF EXISTS "Owners read own traces" ON public.agent_traces;
CREATE POLICY "Owners read own traces" ON public.agent_traces FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND (mission_id IS NULL OR EXISTS (SELECT 1 FROM public.agent_missions m WHERE m.id = mission_id AND m.org_id IS NULL AND m.user_id = auth.uid())));
CREATE POLICY agent_traces_client_read ON public.agent_traces FOR SELECT TO authenticated
  USING (mission_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.agent_missions m WHERE m.id = mission_id AND m.org_id IS NOT NULL AND public.rover_scope_readable(m.org_id, m.space_id)));

-- routine_runs
DROP POLICY IF EXISTS routine_runs_client_read ON public.routine_runs;
DROP POLICY IF EXISTS routine_runs_owner_read ON public.routine_runs;
CREATE POLICY routine_runs_owner_read ON public.routine_runs FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.agent_routines r WHERE r.id = routine_id AND r.org_id IS NULL AND r.user_id = auth.uid()));
CREATE POLICY routine_runs_client_read ON public.routine_runs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.agent_routines r WHERE r.id = routine_id AND r.org_id IS NOT NULL AND public.rover_scope_readable(r.org_id, r.space_id)));

-- lead_chat_messages (personal chats keep their existing owner write path)
DROP POLICY IF EXISTS lead_chat_messages_client_read ON public.lead_chat_messages;
DROP POLICY IF EXISTS "own lead messages" ON public.lead_chat_messages;
CREATE POLICY "own lead messages" ON public.lead_chat_messages FOR ALL TO authenticated
  USING (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.lead_chats c WHERE c.id = chat_id AND c.org_id IS NULL AND c.user_id = auth.uid()))
  WITH CHECK (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.lead_chats c WHERE c.id = chat_id AND c.org_id IS NULL AND c.user_id = auth.uid()));
CREATE POLICY lead_chat_messages_client_read ON public.lead_chat_messages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.lead_chats c WHERE c.id = chat_id AND c.org_id IS NOT NULL AND public.rover_scope_readable(c.org_id, c.space_id)));

-- agent_events: only events about personal prospects (or none) are owner-readable
DROP POLICY IF EXISTS events_owner_read ON public.agent_events;
CREATE POLICY events_owner_read ON public.agent_events FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND (prospect_id IS NULL OR EXISTS (SELECT 1 FROM public.prospects p WHERE p.id = prospect_id AND p.org_id IS NULL AND p.user_id = auth.uid())));