-- Prospects P1 item 1: indexed, account-scoped server pages and maintained activity/contact filters.
ALTER TABLE public.prospects
  ADD COLUMN IF NOT EXISTS last_activity_at timestamptz,
  ADD COLUMN IF NOT EXISTS has_contact boolean NOT NULL DEFAULT false;

UPDATE public.prospects p SET last_activity_at = x.latest
FROM (SELECT prospect_id, max(created_at) latest FROM public.prospect_activities GROUP BY prospect_id) x
WHERE x.prospect_id = p.id AND p.last_activity_at IS DISTINCT FROM x.latest;
UPDATE public.prospects p SET has_contact = true
WHERE EXISTS (SELECT 1 FROM public.contacts c WHERE c.prospect_id = p.id) AND NOT p.has_contact;

CREATE INDEX IF NOT EXISTS prospects_personal_created_idx ON public.prospects (user_id, created_at DESC, id DESC) WHERE org_id IS NULL;
CREATE INDEX IF NOT EXISTS prospects_client_created_idx ON public.prospects (org_id, space_id, created_at DESC, id DESC) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS prospects_client_score_idx ON public.prospects (org_id, space_id, opportunity_score DESC, id DESC) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS prospects_client_name_idx ON public.prospects (org_id, space_id, lower(business_name), id) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS prospects_client_activity_idx ON public.prospects (org_id, space_id, last_activity_at DESC, id DESC) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS prospects_client_due_idx ON public.prospects (org_id, space_id, next_action_due, id) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS prospects_name_trgm ON public.prospects USING gin(lower(business_name) extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS prospects_website_trgm ON public.prospects USING gin(lower(coalesce(website, '')) extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS prospects_city_trgm ON public.prospects USING gin(lower(coalesce(city, '')) extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS prospects_industry_idx ON public.prospects (industry);
CREATE INDEX IF NOT EXISTS prospects_priority_idx ON public.prospects (priority);
CREATE INDEX IF NOT EXISTS prospects_starred_idx ON public.prospects (starred) WHERE starred;

CREATE OR REPLACE FUNCTION public.prospect_activity_rollup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid := coalesce(NEW.prospect_id, OLD.prospect_id);
BEGIN
  UPDATE public.prospects SET last_activity_at = (SELECT max(created_at) FROM public.prospect_activities WHERE prospect_id = _id) WHERE id = _id;
  IF TG_OP = 'UPDATE' AND OLD.prospect_id IS DISTINCT FROM NEW.prospect_id THEN
    UPDATE public.prospects SET last_activity_at = (SELECT max(created_at) FROM public.prospect_activities WHERE prospect_id = OLD.prospect_id) WHERE id = OLD.prospect_id;
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.prospect_activity_rollup() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prospect_activity_rollup ON public.prospect_activities;
CREATE TRIGGER prospect_activity_rollup AFTER INSERT OR DELETE OR UPDATE OF prospect_id, created_at ON public.prospect_activities
FOR EACH ROW EXECUTE FUNCTION public.prospect_activity_rollup();

CREATE OR REPLACE FUNCTION public.prospect_contact_rollup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid := coalesce(NEW.prospect_id, OLD.prospect_id);
BEGIN
  UPDATE public.prospects SET has_contact = EXISTS (SELECT 1 FROM public.contacts WHERE prospect_id = _id) WHERE id = _id;
  IF TG_OP = 'UPDATE' AND OLD.prospect_id IS DISTINCT FROM NEW.prospect_id THEN
    UPDATE public.prospects SET has_contact = EXISTS (SELECT 1 FROM public.contacts WHERE prospect_id = OLD.prospect_id) WHERE id = OLD.prospect_id;
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.prospect_contact_rollup() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prospect_contact_rollup ON public.contacts;
CREATE TRIGGER prospect_contact_rollup AFTER INSERT OR DELETE OR UPDATE OF prospect_id ON public.contacts
FOR EACH ROW EXECUTE FUNCTION public.prospect_contact_rollup();

-- SECURITY INVOKER: caller RLS remains active. The explicit scope predicate also rejects forged account pairs.
CREATE OR REPLACE FUNCTION public.prospect_list_page(
  _org uuid, _space uuid, _q text, _stage text, _priority text, _industry text,
  _starred boolean, _min_score integer, _max_score integer, _has_contact boolean,
  _activity_before timestamptz, _activity_after timestamptz, _sort text,
  _cursor_value text, _cursor_id uuid, _limit integer
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
DECLARE _where text; _order text; _cursor text := ''; _out jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  IF _org IS NULL AND _space IS NULL THEN
    _where := 'p.user_id = auth.uid() AND p.org_id IS NULL';
  ELSIF _org IS NOT NULL AND _space IS NOT NULL AND public.rover_scope_readable(_org, _space) THEN
    _where := 'p.org_id = $1 AND p.space_id = $2';
  ELSE RAISE EXCEPTION 'You do not have access to that account' USING ERRCODE = '42501'; END IF;
  _where := _where || ' AND ($3 IS NULL OR p.business_name ILIKE $3 OR coalesce(p.website,'''') ILIKE $3 OR coalesce(p.city,'''') ILIKE $3)';
  _where := _where || ' AND ($4 IS NULL OR p.status = $4) AND ($5 IS NULL OR p.priority = $5) AND ($6 IS NULL OR p.industry = $6)';
  _where := _where || ' AND ($7 IS NULL OR p.starred = $7) AND ($8 IS NULL OR p.opportunity_score >= $8) AND ($9 IS NULL OR p.opportunity_score <= $9)';
  _where := _where || ' AND ($10 IS NULL OR p.has_contact = $10) AND ($11 IS NULL OR p.last_activity_at < $11) AND ($12 IS NULL OR p.last_activity_at >= $12)';
  CASE _sort
    WHEN 'score' THEN
      _order := 'coalesce(p.opportunity_score,-1) DESC, p.id DESC';
      IF _cursor_id IS NOT NULL THEN _cursor := ' AND (coalesce(p.opportunity_score,-1),p.id) < (coalesce(nullif($13,'''')::integer,-1),$14)'; END IF;
    WHEN 'name' THEN
      _order := 'lower(p.business_name), p.id';
      IF _cursor_id IS NOT NULL THEN _cursor := ' AND (lower(p.business_name),p.id) > ($13,$14)'; END IF;
    WHEN 'activity' THEN
      _order := 'coalesce(p.last_activity_at,''epoch''::timestamptz) DESC, p.id DESC';
      IF _cursor_id IS NOT NULL THEN _cursor := ' AND (coalesce(p.last_activity_at,''epoch''::timestamptz),p.id) < (coalesce(nullif($13,'''')::timestamptz,''epoch''::timestamptz),$14)'; END IF;
    WHEN 'due' THEN
      _order := 'coalesce(p.next_action_due,''infinity''::timestamptz), p.id';
      IF _cursor_id IS NOT NULL THEN _cursor := ' AND (coalesce(p.next_action_due,''infinity''::timestamptz),p.id) > (coalesce(nullif($13,'''')::timestamptz,''infinity''::timestamptz),$14)'; END IF;
    ELSE
      _order := 'p.created_at DESC, p.id DESC';
      IF _cursor_id IS NOT NULL THEN _cursor := ' AND (p.created_at,p.id) < (nullif($13,'''')::timestamptz,$14)'; END IF;
  END CASE;
  EXECUTE format('WITH page AS (SELECT p.*, count(*) OVER() AS _total FROM public.prospects p WHERE %s%s ORDER BY %s LIMIT $15) SELECT jsonb_build_object(''items'',coalesce(jsonb_agg(to_jsonb(page)-''_total''),''[]''::jsonb),''total'',coalesce(max(page._total),0)) FROM page', _where, _cursor, _order)
  INTO _out USING _org,_space,_q,_stage,_priority,_industry,_starred,_min_score,_max_score,_has_contact,_activity_before,_activity_after,_cursor_value,_cursor_id,least(greatest(coalesce(_limit,50),1),50);
  RETURN _out;
END $$;
REVOKE ALL ON FUNCTION public.prospect_list_page(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,text,text,uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prospect_list_page(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,text,text,uuid,integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prospect_filter_counts(
  _org uuid, _space uuid, _q text, _stage text, _priority text, _industry text,
  _starred boolean, _min_score integer, _max_score integer, _has_contact boolean,
  _activity_before timestamptz, _activity_after timestamptz
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
DECLARE _where text; _out jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  IF _org IS NULL AND _space IS NULL THEN _where := 'p.user_id = auth.uid() AND p.org_id IS NULL';
  ELSIF _org IS NOT NULL AND _space IS NOT NULL AND public.rover_scope_readable(_org, _space) THEN _where := 'p.org_id = $1 AND p.space_id = $2';
  ELSE RAISE EXCEPTION 'You do not have access to that account' USING ERRCODE = '42501'; END IF;
  _where := _where || ' AND ($3 IS NULL OR p.business_name ILIKE $3 OR coalesce(p.website,'''') ILIKE $3 OR coalesce(p.city,'''') ILIKE $3)';
  _where := _where || ' AND ($4 IS NULL OR p.status = $4) AND ($5 IS NULL OR p.priority = $5) AND ($6 IS NULL OR p.industry = $6)';
  _where := _where || ' AND ($7 IS NULL OR p.starred = $7) AND ($8 IS NULL OR p.opportunity_score >= $8) AND ($9 IS NULL OR p.opportunity_score <= $9)';
  _where := _where || ' AND ($10 IS NULL OR p.has_contact = $10) AND ($11 IS NULL OR p.last_activity_at < $11) AND ($12 IS NULL OR p.last_activity_at >= $12)';
  EXECUTE format('WITH base AS (SELECT p.* FROM public.prospects p WHERE %s), stages AS (SELECT coalesce(jsonb_object_agg(status,n),''{}''::jsonb) v FROM (SELECT status,count(*) n FROM base GROUP BY status) s), priorities AS (SELECT coalesce(jsonb_object_agg(priority,n),''{}''::jsonb) v FROM (SELECT priority,count(*) n FROM base WHERE priority IS NOT NULL GROUP BY priority) s), industries AS (SELECT coalesce(jsonb_object_agg(industry,n),''{}''::jsonb) v FROM (SELECT industry,count(*) n FROM base GROUP BY industry) s) SELECT jsonb_build_object(''total'',(SELECT count(*) FROM base),''stages'',(SELECT v FROM stages),''priorities'',(SELECT v FROM priorities),''industries'',(SELECT v FROM industries),''starred'',(SELECT count(*) FROM base WHERE starred),''withContact'',(SELECT count(*) FROM base WHERE has_contact))', _where)
  INTO _out USING _org,_space,_q,_stage,_priority,_industry,_starred,_min_score,_max_score,_has_contact,_activity_before,_activity_after;
  RETURN _out;
END $$;
REVOKE ALL ON FUNCTION public.prospect_filter_counts(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prospect_filter_counts(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz) TO authenticated, service_role;
