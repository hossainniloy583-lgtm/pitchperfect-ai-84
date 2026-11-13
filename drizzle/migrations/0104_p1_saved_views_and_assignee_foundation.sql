-- Prospects P1 items 2/3 foundation: saved views and the real assignee column used by the Assigned-to-me view.
ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS assignee_id uuid;
CREATE INDEX IF NOT EXISTS prospects_assignee_idx ON public.prospects (org_id, space_id, assignee_id) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS prospects_personal_assignee_idx ON public.prospects (user_id, assignee_id) WHERE org_id IS NULL;

CREATE TABLE public.prospect_saved_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  org_id uuid,
  space_id uuid,
  name text NOT NULL,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prospect_saved_views_scope_chk CHECK ((org_id IS NULL AND space_id IS NULL) OR (org_id IS NOT NULL AND space_id IS NOT NULL)),
  CONSTRAINT prospect_saved_views_name_chk CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT prospect_saved_views_filters_chk CHECK (jsonb_typeof(filters) = 'object'),
  CONSTRAINT prospect_saved_views_org_fk FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE CASCADE,
  CONSTRAINT prospect_saved_views_space_fk FOREIGN KEY (org_id,space_id) REFERENCES public.spaces(org_id,id) ON DELETE CASCADE
);
REVOKE ALL ON public.prospect_saved_views FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.prospect_saved_views TO authenticated;
GRANT ALL ON public.prospect_saved_views TO service_role;
ALTER TABLE public.prospect_saved_views ENABLE ROW LEVEL SECURITY;
CREATE POLICY prospect_saved_views_personal_read ON public.prospect_saved_views FOR SELECT TO authenticated USING (auth.uid() = user_id AND org_id IS NULL);
CREATE POLICY prospect_saved_views_client_read ON public.prospect_saved_views FOR SELECT TO authenticated USING (org_id IS NOT NULL AND public.rover_scope_readable(org_id,space_id));
CREATE UNIQUE INDEX prospect_saved_views_personal_name_uq ON public.prospect_saved_views (user_id,lower(name)) WHERE org_id IS NULL;
CREATE UNIQUE INDEX prospect_saved_views_client_name_uq ON public.prospect_saved_views (org_id,space_id,lower(name)) WHERE org_id IS NOT NULL;

-- v2 adds built-in-view semantics and assignee filtering; the explicit account check still runs once.
CREATE OR REPLACE FUNCTION public.prospect_list_page_v2(
  _org uuid, _space uuid, _q text, _stage text, _priority text, _industry text,
  _starred boolean, _min_score integer, _max_score integer, _has_contact boolean,
  _activity_before timestamptz, _activity_after timestamptz, _sort text,
  _cursor_value text, _cursor_id uuid, _limit integer, _assignee uuid,
  _not_contacted boolean, _no_reply_before timestamptz
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _where text; _order text; _cursor text := ''; _out jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  IF _org IS NULL AND _space IS NULL THEN _where := 'p.user_id = auth.uid() AND p.org_id IS NULL';
  ELSIF _org IS NOT NULL AND _space IS NOT NULL AND public.rover_scope_readable(_org, _space) THEN _where := 'p.org_id = $1 AND p.space_id = $2';
  ELSE RAISE EXCEPTION 'You do not have access to that account' USING ERRCODE = '42501'; END IF;
  _where := _where || ' AND ($3 IS NULL OR p.business_name ILIKE $3 OR coalesce(p.website,'''') ILIKE $3 OR coalesce(p.city,'''') ILIKE $3)';
  _where := _where || ' AND ($4 IS NULL OR p.status = $4) AND ($5 IS NULL OR p.priority = $5) AND ($6 IS NULL OR p.industry = $6)';
  _where := _where || ' AND ($7 IS NULL OR p.starred = $7) AND ($8 IS NULL OR p.opportunity_score >= $8) AND ($9 IS NULL OR p.opportunity_score <= $9)';
  _where := _where || ' AND ($10 IS NULL OR p.has_contact = $10) AND ($11 IS NULL OR p.last_activity_at < $11) AND ($12 IS NULL OR p.last_activity_at >= $12)';
  _where := _where || ' AND ($16 IS NULL OR p.assignee_id = $16) AND (NOT coalesce($17,false) OR p.status IN (''New'',''Reviewed'',''Ready to Contact''))';
  _where := _where || ' AND ($18 IS NULL OR (p.status = ''Contacted'' AND coalesce(p.last_activity_at,p.updated_at,p.created_at) < $18))';
  CASE _sort
    WHEN 'score' THEN _order := 'coalesce(p.opportunity_score,-1) DESC, p.id DESC'; IF _cursor_id IS NOT NULL THEN _cursor := ' AND (coalesce(p.opportunity_score,-1),p.id) < (coalesce(nullif($13,'''')::integer,-1),$14)'; END IF;
    WHEN 'name' THEN _order := 'lower(p.business_name), p.id'; IF _cursor_id IS NOT NULL THEN _cursor := ' AND (lower(p.business_name),p.id) > ($13,$14)'; END IF;
    WHEN 'activity' THEN _order := 'coalesce(p.last_activity_at,''epoch''::timestamptz) DESC, p.id DESC'; IF _cursor_id IS NOT NULL THEN _cursor := ' AND (coalesce(p.last_activity_at,''epoch''::timestamptz),p.id) < (coalesce(nullif($13,'''')::timestamptz,''epoch''::timestamptz),$14)'; END IF;
    WHEN 'due' THEN _order := 'coalesce(p.next_action_due,''infinity''::timestamptz), p.id'; IF _cursor_id IS NOT NULL THEN _cursor := ' AND (coalesce(p.next_action_due,''infinity''::timestamptz),p.id) > (coalesce(nullif($13,'''')::timestamptz,''infinity''::timestamptz),$14)'; END IF;
    ELSE _order := 'p.created_at DESC, p.id DESC'; IF _cursor_id IS NOT NULL THEN _cursor := ' AND (p.created_at,p.id) < (nullif($13,'''')::timestamptz,$14)'; END IF;
  END CASE;
  EXECUTE format('WITH page AS (SELECT p.*, count(*) OVER() AS _total FROM public.prospects p WHERE %s%s ORDER BY %s LIMIT $15) SELECT jsonb_build_object(''items'',coalesce(jsonb_agg(to_jsonb(page)-''_total''),''[]''::jsonb),''total'',coalesce(max(page._total),0)) FROM page', _where, _cursor, _order)
  INTO _out USING _org,_space,_q,_stage,_priority,_industry,_starred,_min_score,_max_score,_has_contact,_activity_before,_activity_after,_cursor_value,_cursor_id,least(greatest(coalesce(_limit,50),1),50),_assignee,_not_contacted,_no_reply_before;
  RETURN _out;
END $$;
REVOKE ALL ON FUNCTION public.prospect_list_page_v2(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,text,text,uuid,integer,uuid,boolean,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prospect_list_page_v2(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,text,text,uuid,integer,uuid,boolean,timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prospect_filter_counts_v2(
  _org uuid, _space uuid, _q text, _stage text, _priority text, _industry text,
  _starred boolean, _min_score integer, _max_score integer, _has_contact boolean,
  _activity_before timestamptz, _activity_after timestamptz, _assignee uuid,
  _not_contacted boolean, _no_reply_before timestamptz
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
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
  _where := _where || ' AND ($13 IS NULL OR p.assignee_id = $13) AND (NOT coalesce($14,false) OR p.status IN (''New'',''Reviewed'',''Ready to Contact''))';
  _where := _where || ' AND ($15 IS NULL OR (p.status = ''Contacted'' AND coalesce(p.last_activity_at,p.updated_at,p.created_at) < $15))';
  EXECUTE format('WITH base AS (SELECT p.* FROM public.prospects p WHERE %s), stages AS (SELECT coalesce(jsonb_object_agg(status,n),''{}''::jsonb) v FROM (SELECT status,count(*) n FROM base GROUP BY status) s), priorities AS (SELECT coalesce(jsonb_object_agg(priority,n),''{}''::jsonb) v FROM (SELECT priority,count(*) n FROM base WHERE priority IS NOT NULL GROUP BY priority) s), industries AS (SELECT coalesce(jsonb_object_agg(industry,n),''{}''::jsonb) v FROM (SELECT industry,count(*) n FROM base GROUP BY industry) s), assignees AS (SELECT coalesce(jsonb_object_agg(assignee_id::text,n),''{}''::jsonb) v FROM (SELECT assignee_id,count(*) n FROM base WHERE assignee_id IS NOT NULL GROUP BY assignee_id) s) SELECT jsonb_build_object(''total'',(SELECT count(*) FROM base),''stages'',(SELECT v FROM stages),''priorities'',(SELECT v FROM priorities),''industries'',(SELECT v FROM industries),''assignees'',(SELECT v FROM assignees),''starred'',(SELECT count(*) FROM base WHERE starred),''withContact'',(SELECT count(*) FROM base WHERE has_contact))', _where)
  INTO _out USING _org,_space,_q,_stage,_priority,_industry,_starred,_min_score,_max_score,_has_contact,_activity_before,_activity_after,_assignee,_not_contacted,_no_reply_before;
  RETURN _out;
END $$;
REVOKE ALL ON FUNCTION public.prospect_filter_counts_v2(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,uuid,boolean,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prospect_filter_counts_v2(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,uuid,boolean,timestamptz) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.prospect_list_page(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,text,text,uuid,integer) FROM authenticated;
REVOKE ALL ON FUNCTION public.prospect_filter_counts(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz) FROM authenticated;
COMMENT ON FUNCTION public.prospect_list_page(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,text,text,uuid,integer) IS 'DEPRECATED: replaced by prospect_list_page_v2 with saved-view and assignee filters.';
COMMENT ON FUNCTION public.prospect_filter_counts(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz) IS 'DEPRECATED: replaced by prospect_filter_counts_v2 with saved-view and assignee filters.';
