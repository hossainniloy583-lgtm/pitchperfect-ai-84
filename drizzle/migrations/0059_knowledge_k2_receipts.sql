-- Knowledge K2: citation ids on AI outputs (ids only, never bodies) and a usage log for "Used in N outputs".
CREATE OR REPLACE FUNCTION public.knowledge_ids_valid(_ids text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(array_length(_ids, 1), 0) <= 80
     AND coalesce(bool_and(x ~ '^(fact|offer|chunk|proof):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'), true)
  FROM unnest(coalesce(_ids, '{}'::text[])) AS x
$$;
REVOKE ALL ON FUNCTION public.knowledge_ids_valid(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.knowledge_ids_valid(text[]) TO authenticated, service_role;

ALTER TABLE public.analyses ADD COLUMN IF NOT EXISTS used_knowledge text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.outreach_messages ADD COLUMN IF NOT EXISTS used_knowledge text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.agent_artifacts ADD COLUMN IF NOT EXISTS used_knowledge text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.agent_messages ADD COLUMN IF NOT EXISTS used_knowledge text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS used_knowledge text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.analyses ADD CONSTRAINT analyses_used_knowledge_chk CHECK (public.knowledge_ids_valid(used_knowledge));
ALTER TABLE public.outreach_messages ADD CONSTRAINT outreach_used_knowledge_chk CHECK (public.knowledge_ids_valid(used_knowledge));
ALTER TABLE public.agent_artifacts ADD CONSTRAINT artifacts_used_knowledge_chk CHECK (public.knowledge_ids_valid(used_knowledge));
ALTER TABLE public.agent_messages ADD CONSTRAINT agent_messages_used_knowledge_chk CHECK (public.knowledge_ids_valid(used_knowledge));
ALTER TABLE public.messages ADD CONSTRAINT messages_used_knowledge_chk CHECK (public.knowledge_ids_valid(used_knowledge));

CREATE TABLE public.knowledge_uses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  citation text NOT NULL CHECK (citation ~ '^(fact|offer|chunk|proof):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  output_kind text NOT NULL CHECK (output_kind IN ('analysis', 'outreach', 'agent_message', 'agent_artifact', 'chat_reply', 'brief')),
  output_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX knowledge_uses_user_time_idx ON public.knowledge_uses (user_id, created_at DESC);
REVOKE ALL ON TABLE public.knowledge_uses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.knowledge_uses TO authenticated;
GRANT ALL ON TABLE public.knowledge_uses TO service_role;
ALTER TABLE public.knowledge_uses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their knowledge uses" ON public.knowledge_uses FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Suggestions may now also come from learned edits, the Verifier and @Rover chat (still proposed only).
ALTER TABLE public.business_facts DROP CONSTRAINT IF EXISTS business_facts_source_chk;
ALTER TABLE public.business_facts ADD CONSTRAINT business_facts_source_chk
  CHECK (source_kind = ANY (ARRAY['manual', 'website', 'document', 'legacy', 'upload', 'text', 'doc', 'learned', 'verifier', 'chat']::text[]));
