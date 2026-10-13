CREATE TABLE public.business_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  workspace_id uuid REFERENCES public.client_workspaces(id) ON DELETE CASCADE,
  section text NOT NULL,
  label text NOT NULL,
  value text NOT NULL,
  source_kind text NOT NULL DEFAULT 'manual',
  source_ref text,
  status text NOT NULL DEFAULT 'confirmed',
  revision integer NOT NULL DEFAULT 1,
  supersedes_id uuid REFERENCES public.business_facts(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  checked_at timestamptz NOT NULL DEFAULT now(),
  forgotten_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_facts_status_chk CHECK (status IN ('proposed','confirmed','superseded','forgotten')),
  CONSTRAINT business_facts_source_chk CHECK (source_kind IN ('manual','website','document','legacy'))
);
CREATE INDEX business_facts_user_idx ON public.business_facts(user_id, status);
GRANT SELECT ON public.business_facts TO authenticated;
GRANT ALL ON public.business_facts TO service_role;
ALTER TABLE public.business_facts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their facts" ON public.business_facts FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE TRIGGER business_facts_updated BEFORE UPDATE ON public.business_facts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.agent_identity_overrides (
  user_id uuid NOT NULL,
  agent_id text NOT NULL,
  display_name text,
  role_label text,
  avatar_path text,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, agent_id)
);
GRANT SELECT ON public.agent_identity_overrides TO authenticated;
GRANT ALL ON public.agent_identity_overrides TO service_role;
ALTER TABLE public.agent_identity_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their agent identities" ON public.agent_identity_overrides FOR SELECT TO authenticated USING (auth.uid() = user_id);

ALTER TABLE public.agent_messages ADD COLUMN IF NOT EXISTS identity_snapshot jsonb;
ALTER TABLE public.agent_artifacts ADD COLUMN IF NOT EXISTS approval_version integer NOT NULL DEFAULT 1;
ALTER TABLE public.agent_tasks ADD COLUMN IF NOT EXISTS depends_on uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.agent_tasks ADD COLUMN IF NOT EXISTS claim_expires_at timestamptz;

CREATE POLICY "Owners read own avatars" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'agent-avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Owners upload own avatars" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'agent-avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Owners update own avatars" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'agent-avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Owners delete own avatars" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'agent-avatars' AND (storage.foldername(name))[1] = auth.uid()::text);