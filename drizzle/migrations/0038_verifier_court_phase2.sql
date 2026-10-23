CREATE TABLE public.verifier_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('banned_phrase','required_phrase','max_words','no_price_first_touch','no_emoji')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  severity text NOT NULL CHECK (severity IN ('critical','warning')),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifier_rules_user_idx ON public.verifier_rules(user_id);
GRANT SELECT ON public.verifier_rules TO authenticated;
GRANT ALL ON public.verifier_rules TO service_role;
ALTER TABLE public.verifier_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read verifier rules" ON public.verifier_rules FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.verifier_rulebooks (
  user_id uuid NOT NULL,
  version integer NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, version)
);
GRANT SELECT ON public.verifier_rulebooks TO authenticated;
GRANT ALL ON public.verifier_rulebooks TO service_role;
ALTER TABLE public.verifier_rulebooks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read rulebooks" ON public.verifier_rulebooks FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.proof_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  workspace_id uuid,
  kind text NOT NULL CHECK (kind IN ('client','result','case_study','deliverable','testimonial')),
  title text NOT NULL CHECK (length(title) BETWEEN 2 AND 160),
  detail text CHECK (detail IS NULL OR length(detail) <= 500),
  metric text CHECK (metric IS NULL OR (length(metric) <= 80 AND metric ~ '[0-9]')),
  source_url text,
  file_path text,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX proof_items_user_idx ON public.proof_items(user_id, kind);
GRANT SELECT ON public.proof_items TO authenticated;
GRANT ALL ON public.proof_items TO service_role;
ALTER TABLE public.proof_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read proof" ON public.proof_items FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.proof_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  verification_id uuid NOT NULL REFERENCES public.verifications(id) ON DELETE CASCADE,
  finding_id uuid NOT NULL,
  proof_id uuid NOT NULL REFERENCES public.proof_items(id) ON DELETE CASCADE,
  rule text NOT NULL,
  resolved boolean NOT NULL DEFAULT false,
  new_verification_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.proof_attachments TO authenticated;
GRANT ALL ON public.proof_attachments TO service_role;
ALTER TABLE public.proof_attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read proof attachments" ON public.proof_attachments FOR SELECT TO authenticated USING (auth.uid() = user_id);

ALTER TABLE public.verifications ADD COLUMN rulebook_version integer NOT NULL DEFAULT 0;
ALTER TABLE public.verifications ADD COLUMN ai_status text NOT NULL DEFAULT 'not_run' CHECK (ai_status IN ('done','not_run','pending_budget','pending_paused','failed'));

CREATE POLICY "Owners read own proof files" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'proof' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Owners upload own proof files" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'proof' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Owners delete own proof files" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'proof' AND (storage.foldername(name))[1] = auth.uid()::text);