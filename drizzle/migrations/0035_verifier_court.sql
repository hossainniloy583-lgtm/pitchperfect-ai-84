CREATE TABLE public.verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  workspace_id uuid,
  source_kind text NOT NULL CHECK (source_kind IN ('mission_artifact','outreach_message','routine_output','playbook_output','proposal','action_approval')),
  source_id uuid NOT NULL,
  prospect_id uuid,
  mission_id uuid,
  kind text NOT NULL,
  title text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  body_hash text NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('pass','pass_with_warnings','revision_required','insufficient_evidence')),
  rounds integer NOT NULL DEFAULT 0,
  author_agent text,
  sentences jsonb NOT NULL DEFAULT '[]'::jsonb,
  ai_checked boolean NOT NULL DEFAULT false,
  checked_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','sent_back','superseded')),
  decided_at timestamptz,
  decided_by uuid,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_kind, source_id, version)
);
CREATE INDEX verifications_user_status_idx ON public.verifications(user_id, status, checked_at DESC);
CREATE TABLE public.verification_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_id uuid NOT NULL REFERENCES public.verifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  sentence_index integer,
  sentence text NOT NULL DEFAULT '',
  rule text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('critical','warning','info')),
  reason text NOT NULL DEFAULT '',
  suggestion text,
  evidence_ids text[] NOT NULL DEFAULT '{}',
  origin text NOT NULL CHECK (origin IN ('rule','ai')),
  resolved text NOT NULL DEFAULT 'open' CHECK (resolved IN ('open','fixed','overruled')),
  overrule_reason text,
  resolved_at timestamptz,
  resolved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT critical_never_overruled CHECK (NOT (severity = 'critical' AND resolved = 'overruled')),
  CONSTRAINT overrule_needs_reason CHECK (resolved <> 'overruled' OR length(coalesce(overrule_reason,'')) >= 10)
);
CREATE INDEX verification_findings_v_idx ON public.verification_findings(verification_id);
GRANT SELECT ON public.verifications TO authenticated;
GRANT SELECT ON public.verification_findings TO authenticated;
GRANT ALL ON public.verifications TO service_role;
GRANT ALL ON public.verification_findings TO service_role;
ALTER TABLE public.verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_findings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read verifications" ON public.verifications FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Owners read verification findings" ON public.verification_findings FOR SELECT TO authenticated USING (auth.uid() = user_id);