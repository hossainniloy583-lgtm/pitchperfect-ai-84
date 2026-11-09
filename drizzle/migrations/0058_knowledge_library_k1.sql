-- K1 Knowledge foundation: owner-only library sources, full-text chunks, fact quotes/sources.
CREATE TABLE public.knowledge_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  workspace_id uuid REFERENCES public.client_workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('upload','website','text','doc')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','ready','failed')),
  error text CHECK (error IS NULL OR char_length(error) <= 300),
  file_path text,
  url text CHECK (url IS NULL OR char_length(url) <= 2048),
  mime text,
  bytes bigint NOT NULL DEFAULT 0 CHECK (bytes >= 0),
  chars integer NOT NULL DEFAULT 0 CHECK (chars >= 0),
  chunk_count integer NOT NULL DEFAULT 0 CHECK (chunk_count >= 0),
  suggestion_count integer NOT NULL DEFAULT 0 CHECK (suggestion_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX knowledge_sources_user_idx ON public.knowledge_sources(user_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE TRIGGER knowledge_sources_updated BEFORE UPDATE ON public.knowledge_sources FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES public.knowledge_sources(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  workspace_id uuid REFERENCES public.client_workspaces(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 2000),
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('english'::regconfig, text)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, position)
);
CREATE INDEX knowledge_chunks_tsv_idx ON public.knowledge_chunks USING gin(tsv);
CREATE INDEX knowledge_chunks_trgm_idx ON public.knowledge_chunks USING gin(text extensions.gin_trgm_ops);
CREATE INDEX knowledge_chunks_scope_idx ON public.knowledge_chunks(user_id, workspace_id);

REVOKE ALL ON TABLE public.knowledge_sources, public.knowledge_chunks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.knowledge_sources, public.knowledge_chunks TO authenticated;
GRANT ALL ON TABLE public.knowledge_sources, public.knowledge_chunks TO service_role;
ALTER TABLE public.knowledge_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their knowledge sources" ON public.knowledge_sources FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Owners read their knowledge chunks" ON public.knowledge_chunks FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Facts: verbatim quote + library source; new source kinds and a dismissed state (additive).
ALTER TABLE public.business_facts ADD COLUMN IF NOT EXISTS quote text CHECK (quote IS NULL OR char_length(quote) <= 600);
ALTER TABLE public.business_facts ADD COLUMN IF NOT EXISTS source_id uuid REFERENCES public.knowledge_sources(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS business_facts_source_idx ON public.business_facts(source_id) WHERE source_id IS NOT NULL;
ALTER TABLE public.business_facts DROP CONSTRAINT IF EXISTS business_facts_source_chk;
ALTER TABLE public.business_facts ADD CONSTRAINT business_facts_source_chk CHECK (source_kind IN ('manual','website','document','legacy','upload','text','doc'));
ALTER TABLE public.business_facts DROP CONSTRAINT IF EXISTS business_facts_status_chk;
ALTER TABLE public.business_facts ADD CONSTRAINT business_facts_status_chk CHECK (status IN ('proposed','confirmed','superseded','forgotten','dismissed'));

-- Atomic per-user quota check + reservation (service-only).
CREATE OR REPLACE FUNCTION public.knowledge_reserve_source(_user uuid, _kind text, _title text, _workspace uuid, _bytes bigint, _url text, _mime text, _max_sources integer, _max_bytes bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer; total bigint; sid uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('knowledge_quota:' || _user::text));
  IF _workspace IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.client_workspaces w WHERE w.id = _workspace AND w.user_id = _user) THEN
    RAISE EXCEPTION 'workspace_not_found';
  END IF;
  SELECT count(*), coalesce(sum(s.bytes), 0) INTO n, total FROM public.knowledge_sources s WHERE s.user_id = _user AND s.deleted_at IS NULL;
  IF n >= _max_sources THEN RAISE EXCEPTION 'source_quota'; END IF;
  IF total + greatest(_bytes, 0) > _max_bytes THEN RAISE EXCEPTION 'storage_quota'; END IF;
  INSERT INTO public.knowledge_sources(user_id, workspace_id, kind, title, bytes, url, mime)
  VALUES (_user, _workspace, _kind, left(_title, 200), greatest(_bytes, 0), _url, _mime) RETURNING id INTO sid;
  RETURN sid;
END $$;
REVOKE ALL ON FUNCTION public.knowledge_reserve_source(uuid, text, text, uuid, bigint, text, text, integer, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.knowledge_reserve_source(uuid, text, text, uuid, bigint, text, text, integer, bigint) TO service_role;

-- Retrieval runs as the caller (RLS: own chunks only). Scope: company + the one selected client.
CREATE OR REPLACE FUNCTION public.knowledge_search(_q text, _workspace uuid, _limit integer DEFAULT 8)
RETURNS TABLE(id uuid, source_id uuid, workspace_id uuid, chunk_position integer, chunk_text text, score real, method text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  WITH q AS (
    SELECT nullif(replace(plainto_tsquery('english'::regconfig, left(coalesce(_q, ''), 300))::text, ' & ', ' | '), '')::tsquery AS tq,
           left(coalesce(_q, ''), 300) AS raw
  ), scoped AS (
    SELECT c.* FROM public.knowledge_chunks c
    JOIN public.knowledge_sources s ON s.id = c.source_id AND s.deleted_at IS NULL AND s.status = 'ready'
    WHERE c.user_id = auth.uid() AND (c.workspace_id IS NULL OR c.workspace_id = _workspace)
  ), fts AS (
    SELECT c.id, c.source_id, c.workspace_id, c.position, c.text, ts_rank_cd(c.tsv, q.tq)::real AS score, 'fts'::text AS method
    FROM scoped c, q WHERE q.tq IS NOT NULL AND c.tsv @@ q.tq
    ORDER BY 6 DESC, c.id LIMIT least(greatest(coalesce(_limit, 8), 1), 20)
  ), trg AS (
    SELECT c.id, c.source_id, c.workspace_id, c.position, c.text, word_similarity(q.raw, c.text)::real AS score, 'trigram'::text AS method
    FROM scoped c, q WHERE NOT EXISTS (SELECT 1 FROM fts) AND char_length(q.raw) >= 3 AND word_similarity(q.raw, c.text) >= 0.3
    ORDER BY 6 DESC, c.id LIMIT least(greatest(coalesce(_limit, 8), 1), 20)
  )
  SELECT * FROM fts UNION ALL SELECT * FROM trg
$$;
REVOKE ALL ON FUNCTION public.knowledge_search(text, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.knowledge_search(text, uuid, integer) TO authenticated, service_role;

-- Private files: owner may read own folder (signed URLs); writes only via server-issued upload tickets / service role.
DROP POLICY IF EXISTS knowledge_files_owner_read ON storage.objects;
CREATE POLICY knowledge_files_owner_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'knowledge-files' AND (storage.foldername(name))[1] = auth.uid()::text);
