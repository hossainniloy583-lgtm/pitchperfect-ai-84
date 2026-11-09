-- Knowledge K3: org (team) knowledge. Exactly one owner per row: user_id (personal) XOR org_id (org).
-- Additive and idempotent: relaxes user_id NOT NULL, adds org/space columns, read-only RLS for members, server-only writes.

ALTER TABLE public.business_facts ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.knowledge_sources ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.knowledge_chunks ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.business_facts ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
ALTER TABLE public.business_facts ADD COLUMN IF NOT EXISTS space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE;
ALTER TABLE public.business_facts ADD COLUMN IF NOT EXISTS published_from uuid REFERENCES public.business_facts(id) ON DELETE SET NULL;
ALTER TABLE public.business_facts ADD COLUMN IF NOT EXISTS created_by uuid;
ALTER TABLE public.business_facts ADD COLUMN IF NOT EXISTS reviewed_by uuid;

ALTER TABLE public.knowledge_sources ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
ALTER TABLE public.knowledge_sources ADD COLUMN IF NOT EXISTS space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE;
ALTER TABLE public.knowledge_sources ADD COLUMN IF NOT EXISTS published_from uuid REFERENCES public.knowledge_sources(id) ON DELETE SET NULL;
ALTER TABLE public.knowledge_sources ADD COLUMN IF NOT EXISTS created_by uuid;

ALTER TABLE public.knowledge_chunks ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
ALTER TABLE public.knowledge_chunks ADD COLUMN IF NOT EXISTS space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE;

ALTER TABLE public.business_facts DROP CONSTRAINT IF EXISTS business_facts_owner_chk;
ALTER TABLE public.business_facts ADD CONSTRAINT business_facts_owner_chk
  CHECK (num_nonnulls(user_id, org_id) = 1 AND (org_id IS NOT NULL OR space_id IS NULL) AND (org_id IS NULL OR workspace_id IS NULL));
ALTER TABLE public.knowledge_sources DROP CONSTRAINT IF EXISTS knowledge_sources_owner_chk;
ALTER TABLE public.knowledge_sources ADD CONSTRAINT knowledge_sources_owner_chk
  CHECK (num_nonnulls(user_id, org_id) = 1 AND (org_id IS NOT NULL OR space_id IS NULL) AND (org_id IS NULL OR workspace_id IS NULL));
ALTER TABLE public.knowledge_chunks DROP CONSTRAINT IF EXISTS knowledge_chunks_owner_chk;
ALTER TABLE public.knowledge_chunks ADD CONSTRAINT knowledge_chunks_owner_chk
  CHECK (num_nonnulls(user_id, org_id) = 1 AND (org_id IS NOT NULL OR space_id IS NULL) AND (org_id IS NULL OR workspace_id IS NULL));

CREATE INDEX IF NOT EXISTS business_facts_org_idx ON public.business_facts(org_id, space_id, section) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS business_facts_published_idx ON public.business_facts(published_from) WHERE published_from IS NOT NULL;
CREATE INDEX IF NOT EXISTS knowledge_sources_org_idx ON public.knowledge_sources(org_id, space_id, created_at DESC) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS knowledge_chunks_org_idx ON public.knowledge_chunks(org_id, space_id) WHERE org_id IS NOT NULL;

-- Scope guard: a space must belong to the row's org; chunks must carry their source's owner and scope.
CREATE OR REPLACE FUNCTION public.knowledge_org_scope_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s record;
BEGIN
  IF NEW.space_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.spaces sp WHERE sp.id = NEW.space_id AND sp.org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'knowledge_space_not_in_org';
  END IF;
  IF TG_TABLE_NAME = 'knowledge_chunks' THEN
    SELECT ks.user_id, ks.org_id, ks.space_id INTO s FROM public.knowledge_sources ks WHERE ks.id = NEW.source_id;
    IF NOT FOUND OR s.user_id IS DISTINCT FROM NEW.user_id OR s.org_id IS DISTINCT FROM NEW.org_id OR s.space_id IS DISTINCT FROM NEW.space_id THEN
      RAISE EXCEPTION 'knowledge_chunk_scope_mismatch';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.knowledge_org_scope_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.knowledge_org_scope_guard() TO service_role;
DROP TRIGGER IF EXISTS business_facts_org_scope ON public.business_facts;
CREATE TRIGGER business_facts_org_scope BEFORE INSERT OR UPDATE OF org_id, space_id ON public.business_facts FOR EACH ROW WHEN (NEW.org_id IS NOT NULL) EXECUTE FUNCTION public.knowledge_org_scope_guard();
DROP TRIGGER IF EXISTS knowledge_sources_org_scope ON public.knowledge_sources;
CREATE TRIGGER knowledge_sources_org_scope BEFORE INSERT OR UPDATE OF org_id, space_id ON public.knowledge_sources FOR EACH ROW WHEN (NEW.org_id IS NOT NULL) EXECUTE FUNCTION public.knowledge_org_scope_guard();
DROP TRIGGER IF EXISTS knowledge_chunks_org_scope ON public.knowledge_chunks;
CREATE TRIGGER knowledge_chunks_org_scope BEFORE INSERT OR UPDATE ON public.knowledge_chunks FOR EACH ROW EXECUTE FUNCTION public.knowledge_org_scope_guard();

-- Policy helpers: non-guest org role, plus space access when the row is space-scoped.
CREATE OR REPLACE FUNCTION public.org_knowledge_readable(_org uuid, _space uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _org IS NOT NULL
     AND coalesce(public.workspace_role(_org) IN ('owner', 'admin', 'manager', 'member'), false)
     AND (_space IS NULL OR public.workspace_access(_org, _space))
$$;
CREATE OR REPLACE FUNCTION public.org_knowledge_admin(_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _org IS NOT NULL AND coalesce(public.workspace_role(_org) IN ('owner', 'admin'), false)
$$;
CREATE OR REPLACE FUNCTION public.org_knowledge_file_readable(_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.knowledge_sources s
    WHERE s.org_id IS NOT NULL AND s.deleted_at IS NULL AND s.file_path = _name
      AND _name = 'org/' || s.org_id::text || '/' || s.id::text
      AND public.org_knowledge_readable(s.org_id, s.space_id)
  )
$$;
REVOKE ALL ON FUNCTION public.org_knowledge_readable(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_knowledge_admin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_knowledge_file_readable(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_knowledge_readable(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.org_knowledge_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.org_knowledge_file_readable(text) TO authenticated, service_role;

-- Privileges: explicit revoke, then read-only for signed-in users; all writes are server-side.
REVOKE ALL ON TABLE public.business_facts, public.knowledge_sources, public.knowledge_chunks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.business_facts, public.knowledge_sources, public.knowledge_chunks TO authenticated;
GRANT ALL ON TABLE public.business_facts, public.knowledge_sources, public.knowledge_chunks TO service_role;

-- Org read policies (personal owner policies stay unchanged; a NULL user_id never matches them).
DROP POLICY IF EXISTS "Org members read org facts" ON public.business_facts;
CREATE POLICY "Org members read org facts" ON public.business_facts FOR SELECT TO authenticated
  USING (org_id IS NOT NULL AND public.org_knowledge_readable(org_id, space_id)
         AND (status = 'confirmed' OR public.org_knowledge_admin(org_id) OR (status = 'proposed' AND created_by = auth.uid())));
DROP POLICY IF EXISTS "Org members read org sources" ON public.knowledge_sources;
CREATE POLICY "Org members read org sources" ON public.knowledge_sources FOR SELECT TO authenticated
  USING (org_id IS NOT NULL AND public.org_knowledge_readable(org_id, space_id) AND (deleted_at IS NULL OR public.org_knowledge_admin(org_id)));
DROP POLICY IF EXISTS "Org members read org chunks" ON public.knowledge_chunks;
CREATE POLICY "Org members read org chunks" ON public.knowledge_chunks FOR SELECT TO authenticated
  USING (org_id IS NOT NULL AND public.org_knowledge_readable(org_id, space_id));

-- Org library search runs as the caller, so RLS decides. Scope: org-wide + the one space.
CREATE OR REPLACE FUNCTION public.knowledge_search_org(_q text, _org uuid, _space uuid, _limit integer DEFAULT 8)
RETURNS TABLE(id uuid, source_id uuid, space_id uuid, chunk_position integer, chunk_text text, score real, method text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  WITH q AS (
    SELECT nullif(replace(plainto_tsquery('english'::regconfig, left(coalesce(_q, ''), 300))::text, ' & ', ' | '), '')::tsquery AS tq,
           left(coalesce(_q, ''), 300) AS raw
  ), scoped AS (
    SELECT c.* FROM public.knowledge_chunks c
    JOIN public.knowledge_sources s ON s.id = c.source_id AND s.deleted_at IS NULL AND s.status = 'ready'
    WHERE c.org_id = _org AND (c.space_id IS NULL OR c.space_id = _space)
  ), fts AS (
    SELECT c.id, c.source_id, c.space_id, c.position, c.text, ts_rank_cd(c.tsv, q.tq)::real AS score, 'fts'::text AS method
    FROM scoped c, q WHERE q.tq IS NOT NULL AND c.tsv @@ q.tq
    ORDER BY 6 DESC, c.id LIMIT least(greatest(coalesce(_limit, 8), 1), 20)
  ), trg AS (
    SELECT c.id, c.source_id, c.space_id, c.position, c.text, word_similarity(q.raw, c.text)::real AS score, 'trigram'::text AS method
    FROM scoped c, q WHERE NOT EXISTS (SELECT 1 FROM fts) AND char_length(q.raw) >= 3 AND word_similarity(q.raw, c.text) >= 0.3
    ORDER BY 6 DESC, c.id LIMIT least(greatest(coalesce(_limit, 8), 1), 20)
  )
  SELECT * FROM fts UNION ALL SELECT * FROM trg
$$;
REVOKE ALL ON FUNCTION public.knowledge_search_org(text, uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.knowledge_search_org(text, uuid, uuid, integer) TO authenticated, service_role;

-- Org source files: knowledge-files/org/{org_id}/{source_id}; read follows the org knowledge rule, writes are server-only.
DROP POLICY IF EXISTS knowledge_files_org_read ON storage.objects;
CREATE POLICY knowledge_files_org_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'knowledge-files' AND (storage.foldername(name))[1] = 'org' AND public.org_knowledge_file_readable(name));

-- Personal opt-in: also use the (single) workspace's knowledge in personal features. Default off.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS knowledge_use_org boolean NOT NULL DEFAULT false;

-- K2 leftover: lead-finder replies carry citation ids (ids only).
ALTER TABLE public.lead_chat_messages ADD COLUMN IF NOT EXISTS used_knowledge text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.lead_chat_messages DROP CONSTRAINT IF EXISTS lead_chat_used_knowledge_chk;
ALTER TABLE public.lead_chat_messages ADD CONSTRAINT lead_chat_used_knowledge_chk CHECK (public.knowledge_ids_valid(used_knowledge));
