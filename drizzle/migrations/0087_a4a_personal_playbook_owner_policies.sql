DROP POLICY IF EXISTS "Owners read their playbooks" ON public.agent_playbooks;
CREATE POLICY "Owners read their playbooks" ON public.agent_playbooks FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND org_id IS NULL);

DROP POLICY IF EXISTS "Owners read their playbook versions" ON public.playbook_versions;
CREATE POLICY "Owners read their playbook versions" ON public.playbook_versions FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.agent_playbooks p
      WHERE p.id = playbook_id AND p.org_id IS NULL AND p.user_id = auth.uid()
    )
  );